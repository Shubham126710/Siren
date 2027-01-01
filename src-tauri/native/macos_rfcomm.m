#import <Foundation/Foundation.h>
#import <AppKit/AppKit.h>
#import <CoreAudio/CoreAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#import <IOBluetooth/IOBluetooth.h>
#import <CoreBluetooth/CoreBluetooth.h>
#import <pthread.h>
#import <stdatomic.h>
#import <stdint.h>
#import <stdio.h>
#import <stdlib.h>
#import <string.h>

// Standard Bluetooth Classic SPP UUID (fallback only).
static const uint8_t kSppUuidBytes[16] = {
    0x00, 0x00, 0x11, 0x01,
    0x00, 0x00, 0x10, 0x00,
    0x80, 0x00, 0x00, 0x80,
    0x5f, 0x9b, 0x34, 0xfb
};

// Anker / Soundcore proprietary RFCOMM service UUID prefix.
// Last 2 bytes encode the model ID (e.g. Q20i A3004 = 0x30 0x04, Space Q45 A3040 = 0x30 0x40).
static const uint8_t kSoundcoreUuidPrefix[14] = {
    0x0c, 0xf1, 0x2d, 0x31,
    0xfa, 0xc3, 0x45, 0x53,
    0xbd, 0x80, 0xd6, 0x83,
    0x2e, 0x7b
};

static BOOL bt_debug_on(void) {
    const char *env = getenv("SIREN_BT_DEBUG");
    if (!env) return NO;
    return strcmp(env, "1") == 0 || strcasecmp(env, "true") == 0 || strcasecmp(env, "yes") == 0;
}

static void write_err(char *buf, size_t len, NSString *msg) {
    if (!buf || len == 0) return;
    const char *utf8 = (msg ?: @"Unknown IOBluetooth error").UTF8String;
    if (!utf8) {
        buf[0] = '\0';
        return;
    }
    strncpy(buf, utf8, len - 1);
    buf[len - 1] = '\0';
}

static BOOL name_looks_soundcore(NSString *name) {
    if (!name) return NO;
    NSString *lower = [name lowercaseString];
    NSArray<NSString *> *markers = @[
        @"soundcore", @"q20i", @"q30", @"q45", @"liberty", @"space q", @"life q", @"anker"
    ];
    for (NSString *marker in markers) {
        if ([lower containsString:marker]) return YES;
    }
    return NO;
}

static NSString *uuid_hex(IOBluetoothSDPUUID *uuid) {
    if (!uuid || uuid.length == 0) return @"";
    const uint8_t *b = (const uint8_t *)uuid.bytes;
    NSMutableString *s = [NSMutableString stringWithCapacity:uuid.length * 2];
    for (NSUInteger i = 0; i < uuid.length; i++) {
        [s appendFormat:@"%02x", b[i]];
    }
    return s;
}

static BOOL uuid_is_soundcore_vendor(IOBluetoothSDPUUID *uuid) {
    if (!uuid || uuid.length != 16) return NO;
    return memcmp(uuid.bytes, kSoundcoreUuidPrefix, sizeof(kSoundcoreUuidPrefix)) == 0;
}

static NSArray<IOBluetoothSDPUUID *> *service_uuids(IOBluetoothSDPServiceRecord *rec) {
    NSMutableArray<IOBluetoothSDPUUID *> *list = [NSMutableArray array];
    IOBluetoothSDPDataElement *el = [rec getAttributeDataElement:kBluetoothSDPAttributeIdentifierServiceClassIDList];
    if (!el) return list;

    if (el.getUUIDValue) {
        [list addObject:el.getUUIDValue];
    } else if (el.getArrayValue) {
        for (IOBluetoothSDPDataElement *item in el.getArrayValue) {
            if (item.getUUIDValue) {
                [list addObject:item.getUUIDValue];
            }
        }
    }
    return list;
}

static void run_on_main(dispatch_block_t block) {
    if ([NSThread isMainThread]) {
        block();
    } else {
        dispatch_sync(dispatch_get_main_queue(), block);
    }
}

@interface SirenRfcommDelegate : NSObject <IOBluetoothRFCOMMChannelDelegate>
@property (nonatomic, strong) NSMutableData *rxBuffer;
@property (nonatomic, strong) NSCondition *rxCond;
@property (nonatomic, assign) BOOL closed;
@property (nonatomic, assign) BOOL openComplete;
@property (nonatomic, assign) IOReturn openStatus;
@end

@implementation SirenRfcommDelegate

- (instancetype)init {
    self = [super init];
    if (self) {
        _rxBuffer = [[NSMutableData alloc] init];
        _rxCond = [[NSCondition alloc] init];
        _closed = NO;
        _openComplete = NO;
        _openStatus = kIOReturnError;
    }
    return self;
}

- (void)rfcommChannelOpenComplete:(IOBluetoothRFCOMMChannel *)rfcommChannel
                           status:(IOReturn)error {
    (void)rfcommChannel;
    [self.rxCond lock];
    self.openComplete = YES;
    self.openStatus = error;
    [self.rxCond broadcast];
    [self.rxCond unlock];
}

- (void)rfcommChannelData:(IOBluetoothRFCOMMChannel *)rfcommChannel
                     data:(void *)dataPointer
                   length:(size_t)dataLength {
    (void)rfcommChannel;
    if (dataPointer && dataLength > 0) {
        [self.rxCond lock];
        [self.rxBuffer appendBytes:dataPointer length:dataLength];
        [self.rxCond broadcast];
        [self.rxCond unlock];
    }
}

- (void)rfcommChannelClosed:(IOBluetoothRFCOMMChannel *)rfcommChannel {
    (void)rfcommChannel;
    [self.rxCond lock];
    self.closed = YES;
    self.openComplete = YES;
    [self.rxCond broadcast];
    [self.rxCond unlock];
}

@end

static NSString *io_return_label(IOReturn err) {
    switch ((unsigned)err) {
        case (unsigned)kIOReturnSuccess: return @"kIOReturnSuccess";
        case (unsigned)kIOReturnError: return @"kIOReturnError · channel busy/held by OS or headset";
        case (unsigned)kIOReturnNoMemory: return @"kIOReturnNoMemory";
        case (unsigned)kIOReturnNoResources: return @"kIOReturnNoResources";
        case (unsigned)kIOReturnIPCError: return @"kIOReturnIPCError";
        case (unsigned)kIOReturnNotOpen: return @"kIOReturnNotOpen";
        case (unsigned)kIOReturnNotReadable: return @"kIOReturnNotReadable";
        case (unsigned)kIOReturnNotWritable: return @"kIOReturnNotWritable";
        case (unsigned)kIOReturnUnsupported: return @"kIOReturnUnsupported";
        case (unsigned)kIOReturnBadArgument: return @"kIOReturnBadArgument";
        case (unsigned)kIOReturnExclusiveAccess: return @"kIOReturnExclusiveAccess";
        case (unsigned)kIOReturnNotPermitted: return @"kIOReturnNotPermitted";
        case (unsigned)kIOReturnBusy: return @"kIOReturnBusy · open already in flight";
        case (unsigned)kIOReturnTimeout: return @"kIOReturnTimeout";
        case (unsigned)kIOReturnNotResponding: return @"kIOReturnNotResponding";
        case (unsigned)kIOReturnOffline: return @"kIOReturnOffline";
        default: return @"IOBluetooth error";
    }
}

static pthread_mutex_t g_lock = PTHREAD_MUTEX_INITIALIZER;
static atomic_int g_open_in_flight = 0;
static IOBluetoothDevice *g_device = nil;
static IOBluetoothRFCOMMChannel *g_channel = nil;
static SirenRfcommDelegate *g_delegate = nil;

static void close_locked(void) {
    if (g_channel) {
        [g_channel setDelegate:nil];
        if ([g_channel isOpen]) {
            [g_channel closeChannel];
        }
        g_channel = nil;
    }
    g_delegate = nil;
    g_device = nil;
}

// Returns 0 on success, -1 on error (UTF-8 message written into err_buf).
int32_t siren_bt_list_paired(char *out_json, size_t out_len, char *err_buf, size_t err_len) {
    @autoreleasepool {
        if (!out_json || out_len == 0) {
            write_err(err_buf, err_len, @"Output buffer is null");
            return -1;
        }

        NSArray *paired = [IOBluetoothDevice pairedDevices];
        if (!paired) {
            paired = @[];
        }

        NSMutableArray<NSDictionary *> *items = [NSMutableArray arrayWithCapacity:paired.count];
        for (id obj in paired) {
            if (![obj isKindOfClass:[IOBluetoothDevice class]]) continue;
            IOBluetoothDevice *dev = (IOBluetoothDevice *)obj;
            NSString *address = [dev addressString] ?: @"";
            NSString *name = [dev name] ?: @"Unknown Bluetooth Device";
            int rssi = [dev isConnected] ? (int)[dev rawRSSI] : -99;

            [items addObject:@{
                @"address": address,
                @"name": name,
                @"rssi": @(rssi),
                @"isPaired": @YES,
                @"isConnected": @([dev isConnected]),
                @"isSoundcore": @(name_looks_soundcore(name))
            }];
        }

        NSError *jsonErr = nil;
        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:items options:0 error:&jsonErr];
        if (!jsonData || jsonErr) {
            write_err(err_buf, err_len, jsonErr.localizedDescription ?: @"JSON serialization failed");
            return -1;
        }

        if (jsonData.length + 1 > out_len) {
            write_err(err_buf, err_len, @"Paired device list exceeded output buffer size");
            return -1;
        }

        if (bt_debug_on()) {
            NSString *preview = [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding];
            fprintf(stderr, "[siren-rfcomm] paired devices: %s\n", (preview ?: @"[]").UTF8String);
        }

        memcpy(out_json, jsonData.bytes, jsonData.length);
        out_json[jsonData.length] = '\0';
        return 0;
    }
}

// Performs a full SDP query and opens the best matching RFCOMM channel:
//   1. Soundcore proprietary UUID128 (0cf12d31-fac3-4553-bd80-d6832e7bXXXX)
//   2. Service named "Self" with an RFCOMM channel ID
//   3. Standard SPP UUID (00001101-0000-1000-8000-00805f9b34fb)
//   4. Explicit preferred_channel (> 0) if provided
static int32_t open_rfcomm_on_main(
    const char *address,
    uint8_t preferred_channel,
    int32_t timeout_ms,
    uint8_t *opened_channel,
    char *err_buf,
    size_t err_len
) {
    pthread_mutex_lock(&g_lock);
    close_locked();

    NSString *addrStr = [NSString stringWithUTF8String:address];
    IOBluetoothDevice *device = [IOBluetoothDevice deviceWithAddressString:addrStr];
    if (!device) {
        pthread_mutex_unlock(&g_lock);
        write_err(err_buf, err_len, [NSString stringWithFormat:@"Device not found for address %@", addrStr]);
        return -1;
    }

    // Fail fast when the headset is offline so offline paired devices never stall
    // the AppKit main thread inside performSDPQuery / openRFCOMMChannelSync.
    if (![device isConnected]) {
        pthread_mutex_unlock(&g_lock);
        write_err(
            err_buf,
            err_len,
            [NSString stringWithFormat:@"Device %@ is offline (connect it in macOS Bluetooth first)", addrStr]
        );
        return -1;
    }

    BOOL debug = bt_debug_on();
    BluetoothRFCOMMChannelID vendorChannel = 0;
    BluetoothRFCOMMChannelID selfChannel = 0;
    BluetoothRFCOMMChannelID sppChannel = 0;
    IOBluetoothSDPUUID *sppUuid = [IOBluetoothSDPUUID uuidWithBytes:kSppUuidBytes length:sizeof(kSppUuidBytes)];

    for (int sdpPass = 0; sdpPass < 2; sdpPass++) {
        if (sdpPass == 1) {
            IOReturn sdpStart = [device performSDPQuery:nil];
            if (debug) {
                fprintf(stderr, "[siren-rfcomm] performSDPQuery(%s, nil) -> 0x%08x\n", addrStr.UTF8String, (unsigned)sdpStart);
            }
            if (sdpStart == kIOReturnSuccess) {
                double waitSec = fmin(2.5, (timeout_ms > 0 ? timeout_ms : 2500) / 1000.0);
                NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:waitSec];
                while ([deadline timeIntervalSinceNow] > 0) {
                    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
                }
            }
        }

        vendorChannel = 0;
        selfChannel = 0;
        sppChannel = 0;
        for (IOBluetoothSDPServiceRecord *rec in device.services) {
            BluetoothRFCOMMChannelID ch = 0;
            if ([rec getRFCOMMChannelID:&ch] != kIOReturnSuccess || ch == 0) {
                continue;
            }
            NSString *svcName = [rec getServiceName] ?: @"(unnamed)";
            NSArray<IOBluetoothSDPUUID *> *uuids = service_uuids(rec);
            if (debug && sdpPass == 0) {
                NSMutableArray<NSString *> *hexList = [NSMutableArray array];
                for (IOBluetoothSDPUUID *u in uuids) [hexList addObject:uuid_hex(u)];
                fprintf(
                    stderr,
                    "[siren-rfcomm] SDP ch=%u name='%s' uuids=[%s]\n",
                    (unsigned)ch,
                    svcName.UTF8String,
                    [hexList componentsJoinedByString:@","].UTF8String
                );
            }
            for (IOBluetoothSDPUUID *u in uuids) {
                if (vendorChannel == 0 && uuid_is_soundcore_vendor(u)) {
                    vendorChannel = ch;
                }
                if (sppChannel == 0 && [u isEqualToUUID:sppUuid]) {
                    sppChannel = ch;
                }
            }
            if (selfChannel == 0 && [[svcName lowercaseString] isEqualToString:@"self"]) {
                selfChannel = ch;
            }
        }

        if (vendorChannel > 0 || selfChannel > 0) break;
    }

    SirenRfcommDelegate *delegate = [[SirenRfcommDelegate alloc] init];

    BluetoothRFCOMMChannelID channelId = 0;
    const char *selectedReason = "none";
    if (vendorChannel > 0) {
        channelId = vendorChannel;
        selectedReason = "soundcore-vendor-uuid128";
    } else if (selfChannel > 0) {
        channelId = selfChannel;
        selectedReason = "sdp-name-Self";
    } else if (preferred_channel > 0) {
        channelId = preferred_channel;
        selectedReason = "preferred-channel";
    } else if (sppChannel > 0) {
        channelId = sppChannel;
        selectedReason = "standard-spp-00001101";
    }

    if (channelId == 0) {
        pthread_mutex_unlock(&g_lock);
        write_err(
            err_buf,
            err_len,
            [NSString stringWithFormat:@"No Soundcore/SPP RFCOMM service found on %@ (%lu records)",
                addrStr,
                (unsigned long)device.services.count]
        );
        return -1;
    }

    if (debug) {
        fprintf(
            stderr,
            "[siren-rfcomm] opening %s ch=%u (%s) onMain=%d\n",
            addrStr.UTF8String,
            (unsigned)channelId,
            selectedReason,
            [NSThread isMainThread]
        );
    }

    IOBluetoothRFCOMMChannel *channel = nil;
    IOReturn openRes = kIOReturnError;
    for (int attempt = 0; attempt < 3; attempt++) {
        openRes = [device openRFCOMMChannelSync:&channel withChannelID:channelId delegate:delegate];
        if (openRes == kIOReturnSuccess && channel) break;
        if (debug) {
            fprintf(
                stderr,
                "[siren-rfcomm] openRFCOMMChannelSync attempt %d failed on ch=%u (IOReturn 0x%08x)\n",
                attempt + 1,
                (unsigned)channelId,
                (unsigned)openRes
            );
        }
        if (attempt < 2) {
            CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.35, true);
        }
    }

    if (openRes != kIOReturnSuccess || !channel) {
        pthread_mutex_unlock(&g_lock);
        write_err(
            err_buf,
            err_len,
            [NSString stringWithFormat:@"openRFCOMMChannelSync failed on %@ (channel %u [%s], IOReturn 0x%08x)",
                addrStr,
                (unsigned)channelId,
                selectedReason,
                (unsigned)openRes]
        );
        return -1;
    }

    g_device = device;
    g_channel = channel;
    g_delegate = delegate;
    if (opened_channel) *opened_channel = channelId;

    pthread_mutex_unlock(&g_lock);
    return 0;
}

// Non-blocking async RFCOMM open: kicks off `openRFCOMMChannelAsync` on the main
// queue (<1ms) and waits on `NSCondition` from the calling background worker thread
// so AppKit/WKWebView UI never freezes when a channel is busy or returns 0xe00002bc.
int32_t siren_bt_open_rfcomm_exact(
    const char *address,
    uint8_t channel_id,
    int32_t timeout_ms,
    char *err_buf,
    size_t err_len
) {
    if (!address || address[0] == '\0') {
        write_err(err_buf, err_len, @"Bluetooth address is empty");
        return -1;
    }
    if (channel_id == 0) {
        write_err(err_buf, err_len, @"RFCOMM channel ID must be > 0");
        return -1;
    }

    int expected = 0;
    if (!atomic_compare_exchange_strong(&g_open_in_flight, &expected, 1)) {
        write_err(
            err_buf,
            err_len,
            [NSString stringWithFormat:@"RFCOMM open skipped on ch.%u (IOReturn 0x%08x · %@)",
                (unsigned)channel_id, (unsigned)kIOReturnBusy, io_return_label(kIOReturnBusy)]
        );
        return -1;
    }

    int32_t eff_timeout_ms = (timeout_ms > 0 && timeout_ms <= 8000) ? timeout_ms : 2500;
    NSString *addrStr = [NSString stringWithUTF8String:address];
    SirenRfcommDelegate *delegate = [[SirenRfcommDelegate alloc] init];
    __block IOBluetoothDevice *device = nil;
    __block IOBluetoothRFCOMMChannel *channel = nil;
    __block IOReturn kickRes = kIOReturnError;
    __block NSString *kickErr = nil;

    run_on_main(^{
        @autoreleasepool {
            pthread_mutex_lock(&g_lock);
            close_locked();
            pthread_mutex_unlock(&g_lock);

            device = [IOBluetoothDevice deviceWithAddressString:addrStr];
            if (!device) {
                kickErr = [NSString stringWithFormat:@"Device not found for address %@", addrStr];
                return;
            }
            if (![device isConnected]) {
                kickRes = kIOReturnOffline;
                kickErr = [NSString stringWithFormat:@"Device %@ is not connected (IOReturn 0x%08x · %@)",
                    addrStr, (unsigned)kickRes, io_return_label(kickRes)];
                return;
            }
            kickRes = [device openRFCOMMChannelAsync:&channel withChannelID:channel_id delegate:delegate];
            if (kickRes != kIOReturnSuccess || !channel) {
                kickErr = [NSString stringWithFormat:@"RFCOMM open failed on %@ ch.%u (IOReturn 0x%08x · %@)",
                    addrStr, (unsigned)channel_id, (unsigned)kickRes, io_return_label(kickRes)];
                if (channel) {
                    [channel setDelegate:nil];
                    if ([channel isOpen]) [channel closeChannel];
                    channel = nil;
                }
            }
        }
    });

    if (kickErr) {
        atomic_store(&g_open_in_flight, 0);
        write_err(err_buf, err_len, kickErr);
        return -1;
    }

    NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:eff_timeout_ms / 1000.0];
    BOOL onMain = [NSThread isMainThread];
    BOOL completed = NO;
    IOReturn finalStatus = kIOReturnTimeout;

    while (YES) {
        [delegate.rxCond lock];
        if (delegate.openComplete) {
            completed = YES;
            finalStatus = delegate.closed ? kIOReturnNotOpen : delegate.openStatus;
            [delegate.rxCond unlock];
            break;
        }
        if ([deadline timeIntervalSinceNow] <= 0) {
            [delegate.rxCond unlock];
            break;
        }
        if (onMain) {
            [delegate.rxCond unlock];
            CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
        } else {
            NSDate *slice = [NSDate dateWithTimeIntervalSinceNow:0.1];
            if ([slice compare:deadline] == NSOrderedDescending) slice = deadline;
            [delegate.rxCond waitUntilDate:slice];
            [delegate.rxCond unlock];
        }
    }

    if (!completed || finalStatus != kIOReturnSuccess) {
        run_on_main(^{
            @autoreleasepool {
                if (channel) {
                    [channel setDelegate:nil];
                    if ([channel isOpen]) {
                        [channel closeChannel];
                    }
                    channel = nil;
                }
            }
        });
        IOReturn errCode = completed ? finalStatus : kIOReturnTimeout;
        atomic_store(&g_open_in_flight, 0);
        write_err(
            err_buf,
            err_len,
            [NSString stringWithFormat:@"RFCOMM open failed on %@ ch.%u (IOReturn 0x%08x · %@)",
                addrStr, (unsigned)channel_id, (unsigned)errCode, io_return_label(errCode)]
        );
        return -1;
    }

    pthread_mutex_lock(&g_lock);
    g_device = device;
    g_channel = channel;
    g_delegate = delegate;
    pthread_mutex_unlock(&g_lock);
    atomic_store(&g_open_in_flight, 0);
    return 0;
}

// Explicit user-triggered recovery: refreshes SDP records to detect any changed RFCOMM
// channel ID for the given UUID128 (e.g., `0000079a-d102-11e1-9b23-00025b00a5a5`),
// then opens it via the single-flight async path.
int32_t siren_bt_reopen_rfcomm_with_sdp(
    const char *address,
    const char *uuid_hex_no_dash,
    uint8_t fallback_channel,
    int32_t timeout_ms,
    uint8_t *opened_channel,
    char *err_buf,
    size_t err_len
) {
    if (opened_channel) *opened_channel = fallback_channel;
    if (!address || address[0] == '\0') {
        write_err(err_buf, err_len, @"Bluetooth address is empty");
        return -1;
    }
    NSString *addrStr = [NSString stringWithUTF8String:address];
    NSString *targetUuid = uuid_hex_no_dash ? [[NSString stringWithUTF8String:uuid_hex_no_dash] lowercaseString] : @"";
    __block uint8_t resolvedChannel = fallback_channel;
    __block IOReturn sdpStatus = kIOReturnSuccess;
    __block BOOL foundDevice = NO;

    run_on_main(^{
        @autoreleasepool {
            pthread_mutex_lock(&g_lock);
            close_locked();
            pthread_mutex_unlock(&g_lock);

            IOBluetoothDevice *dev = [IOBluetoothDevice deviceWithAddressString:addrStr];
            if (!dev) return;
            foundDevice = YES;
            if (![dev isConnected]) {
                sdpStatus = kIOReturnOffline;
                return;
            }
            sdpStatus = [dev performSDPQuery:nil];
            if (sdpStatus == kIOReturnSuccess && targetUuid.length > 0 && dev.services) {
                for (IOBluetoothSDPServiceRecord *rec in dev.services) {
                    BluetoothRFCOMMChannelID ch = 0;
                    if ([rec getRFCOMMChannelID:&ch] != kIOReturnSuccess || ch == 0) continue;
                    for (IOBluetoothSDPUUID *u in service_uuids(rec)) {
                        if ([[uuid_hex(u) lowercaseString] isEqualToString:targetUuid]) {
                            resolvedChannel = ch;
                            break;
                        }
                    }
                }
            }
        }
    });

    if (!foundDevice) {
        write_err(err_buf, err_len, [NSString stringWithFormat:@"Device not found for address %@", addrStr]);
        return -1;
    }
    if (sdpStatus == kIOReturnOffline) {
        write_err(err_buf, err_len, [NSString stringWithFormat:@"Device %@ is offline (IOReturn 0x%08x · %@)", addrStr, (unsigned)sdpStatus, io_return_label(sdpStatus)]);
        return -1;
    }
    if (opened_channel) *opened_channel = resolvedChannel;
    if (bt_debug_on()) {
        fprintf(stderr, "[siren-opov1] Force Re-SDP on %s -> sdpStatus=0x%08x resolved ch=%u\n",
            addrStr.UTF8String, (unsigned)sdpStatus, (unsigned)resolvedChannel);
    }
    return siren_bt_open_rfcomm_exact(address, resolvedChannel, timeout_ms, err_buf, err_len);
}

int32_t siren_bt_open_rfcomm(
    const char *address,
    uint8_t preferred_channel,
    int32_t timeout_ms,
    uint8_t *opened_channel,
    char *err_buf,
    size_t err_len
) {
    if (!address || address[0] == '\0') {
        write_err(err_buf, err_len, @"Bluetooth address is empty");
        return -1;
    }
    __block int32_t rc = -1;
    run_on_main(^{
        @autoreleasepool {
            rc = open_rfcomm_on_main(address, preferred_channel, timeout_ms, opened_channel, err_buf, err_len);
        }
    });
    return rc;
}

// Writes data synchronously on the main run loop respecting RFCOMM MTU.
int32_t siren_bt_write(const uint8_t *data, size_t len, int32_t timeout_ms, char *err_buf, size_t err_len) {
    (void)timeout_ms;
    if (!data || len == 0) return 0;

    __block int32_t rc = -1;
    run_on_main(^{
        @autoreleasepool {
            pthread_mutex_lock(&g_lock);
            if (!g_channel || ![g_channel isOpen]) {
                pthread_mutex_unlock(&g_lock);
                write_err(err_buf, err_len, @"RFCOMM channel is not open");
                return;
            }

            BluetoothRFCOMMMTU mtu = [g_channel getMTU];
            if (mtu == 0) mtu = 128;

            size_t offset = 0;
            while (offset < len) {
                size_t remaining = len - offset;
                UInt16 chunk = (UInt16)(remaining > mtu ? mtu : remaining);
                IOReturn res = [g_channel writeSync:(void *)(data + offset) length:chunk];
                if (res != kIOReturnSuccess) {
                    unsigned code = (unsigned)res;
                    // Tear down stale/dropped channel handles so subsequent commands reopen cleanly
                    // instead of stalling on 0xe00002e7 / kIOReturnNotOpen / pipe errors.
                    if (code == 0xe00002e7 || code == 0xe00002c0 || code == 0xe00002d6 ||
                        code == 0xe00002cd || code == 0xe00002f0 || ![g_channel isOpen]) {
                        IOBluetoothRFCOMMChannel *stale = g_channel;
                        g_channel = nil;
                        pthread_mutex_unlock(&g_lock);
                        @try {
                            [stale setDelegate:nil];
                            [stale closeChannel];
                        } @catch (__unused NSException *ex) {
                        }
                    } else {
                        pthread_mutex_unlock(&g_lock);
                    }
                    write_err(err_buf, err_len, [NSString stringWithFormat:@"RFCOMM writeSync failed (IOReturn 0x%08x)", code]);
                    return;
                }
                offset += chunk;
            }

            pthread_mutex_unlock(&g_lock);
            rc = 0;
        }
    });
    return rc;
}

// Reads buffered RFCOMM data. Uses NSCondition when called off the main thread
// so delegate callbacks arriving on the AppKit main run loop wake us immediately.
int32_t siren_bt_read(uint8_t *out_buf, size_t max_len, int32_t timeout_ms, size_t *out_read, char *err_buf, size_t err_len) {
    @autoreleasepool {
        if (out_read) *out_read = 0;
        if (!out_buf || max_len == 0) {
            write_err(err_buf, err_len, @"Read buffer is null");
            return -1;
        }

        pthread_mutex_lock(&g_lock);
        SirenRfcommDelegate *delegate = g_delegate;
        IOBluetoothRFCOMMChannel *channel = g_channel;
        pthread_mutex_unlock(&g_lock);

        if (!delegate || !channel) {
            write_err(err_buf, err_len, @"RFCOMM channel is closed");
            return -1;
        }

        NSDate *deadline = [NSDate dateWithTimeIntervalSinceNow:(timeout_ms > 0 ? timeout_ms : 0) / 1000.0];
        BOOL onMain = [NSThread isMainThread];

        while (YES) {
            [delegate.rxCond lock];
            size_t available = delegate.rxBuffer.length;
            if (available > 0) {
                size_t take = available > max_len ? max_len : available;
                [delegate.rxBuffer getBytes:out_buf length:take];
                [delegate.rxBuffer replaceBytesInRange:NSMakeRange(0, take) withBytes:NULL length:0];
                [delegate.rxCond unlock];
                if (out_read) *out_read = take;
                return 0;
            }
            if (delegate.closed) {
                [delegate.rxCond unlock];
                write_err(err_buf, err_len, @"RFCOMM channel closed by remote device");
                return -1;
            }
            if ([deadline timeIntervalSinceNow] <= 0) {
                [delegate.rxCond unlock];
                return 1; // Timeout
            }
            if (onMain) {
                [delegate.rxCond unlock];
                CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.02, true);
            } else {
                [delegate.rxCond waitUntilDate:deadline];
                [delegate.rxCond unlock];
            }
        }
    }
}

void siren_bt_close(void) {
    pthread_mutex_lock(&g_lock);
    BOOL hasHandle = (g_channel != nil || g_device != nil || g_delegate != nil);
    pthread_mutex_unlock(&g_lock);
    if (!hasHandle) {
        return;
    }
    if ([NSThread isMainThread]) {
        @autoreleasepool {
            pthread_mutex_lock(&g_lock);
            close_locked();
            pthread_mutex_unlock(&g_lock);
        }
    } else {
        dispatch_async(dispatch_get_main_queue(), ^{
            @autoreleasepool {
                pthread_mutex_lock(&g_lock);
                close_locked();
                pthread_mutex_unlock(&g_lock);
            }
        });
    }
}

// ── Read-only SDP + BLE GATT diagnostic probe (ZERO mutating writes) ──

static NSString *format_uuid_dashed(NSString *hex) {
    if (hex.length == 32) {
        return [NSString stringWithFormat:@"%@-%@-%@-%@-%@",
            [hex substringWithRange:NSMakeRange(0, 8)],
            [hex substringWithRange:NSMakeRange(8, 4)],
            [hex substringWithRange:NSMakeRange(12, 4)],
            [hex substringWithRange:NSMakeRange(16, 4)],
            [hex substringWithRange:NSMakeRange(20, 12)]];
    }
    return hex ?: @"";
}

@interface SirenBleProbeDelegate : NSObject <CBCentralManagerDelegate, CBPeripheralDelegate>
@property (nonatomic, strong) NSMutableArray<NSMutableDictionary *> *found;
@property (nonatomic, strong) NSMutableSet<NSUUID *> *seen;
@property (nonatomic, copy) NSString *targetLower;
@property (nonatomic, strong) NSString *btStateLabel;
@property (nonatomic, assign) BOOL ready;
@end

@implementation SirenBleProbeDelegate

- (instancetype)initWithTarget:(NSString *)target {
    self = [super init];
    if (self) {
        _found = [NSMutableArray array];
        _seen = [NSMutableSet set];
        _targetLower = [(target ?: @"") lowercaseString];
        _btStateLabel = @"unknown";
        _ready = NO;
    }
    return self;
}

- (void)centralManagerDidUpdateState:(CBCentralManager *)central {
    switch (central.state) {
        case CBManagerStatePoweredOn:
            self.btStateLabel = @"poweredOn";
            self.ready = YES;
            [central scanForPeripheralsWithServices:nil options:@{CBCentralManagerScanOptionAllowDuplicatesKey: @NO}];
            break;
        case CBManagerStateUnauthorized:
            self.btStateLabel = @"unauthorized";
            break;
        case CBManagerStatePoweredOff:
            self.btStateLabel = @"poweredOff";
            break;
        case CBManagerStateUnsupported:
            self.btStateLabel = @"unsupported";
            break;
        default:
            self.btStateLabel = @"unknown";
            break;
    }
}

- (void)centralManager:(CBCentralManager *)central
 didDiscoverPeripheral:(CBPeripheral *)peripheral
     advertisementData:(NSDictionary<NSString *, id> *)advertisementData
                  RSSI:(NSNumber *)RSSI {
    (void)central;
    NSString *name = peripheral.name ?: advertisementData[CBAdvertisementDataLocalNameKey] ?: @"";
    NSString *lower = [name lowercaseString];
    BOOL matches = self.targetLower.length > 0 && ([lower containsString:self.targetLower] || [lower containsString:@"realme"] || [lower containsString:@"t310"]);
    if (!matches) return;
    if ([self.seen containsObject:peripheral.identifier]) return;
    [self.seen addObject:peripheral.identifier];

    NSMutableArray<NSString *> *advServices = [NSMutableArray array];
    for (CBUUID *u in advertisementData[CBAdvertisementDataServiceUUIDsKey]) {
        [advServices addObject:u.UUIDString];
    }
    NSMutableDictionary *entry = [@{
        @"id": peripheral.identifier.UUIDString ?: @"",
        @"name": name,
        @"rssi": RSSI ?: @(0),
        @"advertisedServices": advServices,
        @"gattServices": [NSMutableArray array]
    } mutableCopy];
    [self.found addObject:entry];
}

@end

// Strictly read-only inspection of paired Classic Bluetooth SDP records and
// passive BLE advertisement service UUIDs. Never opens an RFCOMM channel or
// writes to any BLE characteristic.
int32_t siren_bt_probe_device(
    const char *address,
    char *out_json,
    size_t out_len,
    char *err_buf,
    size_t err_len
) {
    @autoreleasepool {
        if (!out_json || out_len == 0) {
            write_err(err_buf, err_len, @"Output buffer is null");
            return -1;
        }

        NSString *requestedAddr = address ? [[NSString stringWithUTF8String:address] lowercaseString] : @"";
        requestedAddr = [[requestedAddr stringByReplacingOccurrencesOfString:@":" withString:@""]
            stringByReplacingOccurrencesOfString:@"-" withString:@""];

        __block NSMutableDictionary *report = [NSMutableDictionary dictionary];
        __block NSString *probeErr = nil;

        run_on_main(^{
            @autoreleasepool {
                NSArray *paired = [IOBluetoothDevice pairedDevices] ?: @[];
                IOBluetoothDevice *target = nil;
                for (IOBluetoothDevice *dev in paired) {
                    NSString *devAddr = [[(dev.addressString ?: @"") lowercaseString]
                        stringByReplacingOccurrencesOfString:@":" withString:@""];
                    devAddr = [devAddr stringByReplacingOccurrencesOfString:@"-" withString:@""];
                    NSString *lowerName = [(dev.name ?: @"") lowercaseString];
                    if (requestedAddr.length > 0 && [devAddr isEqualToString:requestedAddr]) {
                        target = dev;
                        break;
                    }
                    if (requestedAddr.length == 0 &&
                        ([lowerName containsString:@"t310"] || [lowerName containsString:@"realme"])) {
                        target = dev;
                        break;
                    }
                }

                if (!target) {
                    probeErr = requestedAddr.length > 0
                        ? @"Requested Bluetooth device not found in paired list"
                        : @"realme Buds T310 not found in paired Bluetooth devices";
                    return;
                }

                NSMutableArray *sdpList = [NSMutableArray array];
                NSArray *services = target.services;
                if ((!services || services.count == 0) && [target isConnected]) {
                    [target performSDPQuery:nil];
                    NSDate *sdpDeadline = [NSDate dateWithTimeIntervalSinceNow:2.5];
                    while ([[NSDate date] compare:sdpDeadline] == NSOrderedAscending) {
                        CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
                        services = target.services;
                        if (services && services.count > 0) break;
                    }
                }

                for (IOBluetoothSDPServiceRecord *rec in (services ?: @[])) {
                    BluetoothRFCOMMChannelID ch = 0;
                    IOReturn chRc = [rec getRFCOMMChannelID:&ch];
                    NSMutableArray<NSString *> *uuids = [NSMutableArray array];
                    for (IOBluetoothSDPUUID *u in service_uuids(rec)) {
                        [uuids addObject:format_uuid_dashed(uuid_hex(u))];
                    }
                    [sdpList addObject:@{
                        @"serviceName": rec.getServiceName ?: @"(unnamed)",
                        @"rfcommChannel": (chRc == kIOReturnSuccess) ? @(ch) : [NSNull null],
                        @"uuids": uuids
                    }];
                }

                // Passive, read-only BLE scan (1.8s) to capture advertised GATT service UUIDs.
                SirenBleProbeDelegate *bleDelegate = [[SirenBleProbeDelegate alloc] initWithTarget:(target.name ?: @"realme")];
                CBCentralManager *central = [[CBCentralManager alloc] initWithDelegate:bleDelegate queue:nil];
                NSDate *bleDeadline = [NSDate dateWithTimeIntervalSinceNow:1.8];
                while ([[NSDate date] compare:bleDeadline] == NSOrderedAscending) {
                    CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
                }
                if (bleDelegate.ready) {
                    [central stopScan];
                }

                report[@"name"] = target.name ?: @"";
                report[@"address"] = target.addressString ?: @"";
                report[@"isConnected"] = @([target isConnected]);
                report[@"sdpServices"] = sdpList;
                report[@"bleGatt"] = @{
                    @"state": bleDelegate.btStateLabel ?: @"unknown",
                    @"peripherals": bleDelegate.found ?: @[],
                    @"note": @"Passive read-only scan; no GATT connections or writes performed."
                };

                if (bt_debug_on()) {
                    NSLog(@"[siren-probe] %@", report);
                }
            }
        });

        if (probeErr) {
            write_err(err_buf, err_len, probeErr);
            return -1;
        }

        NSError *jsonErr = nil;
        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:report options:0 error:&jsonErr];
        if (!jsonData || jsonErr) {
            write_err(err_buf, err_len, jsonErr.localizedDescription ?: @"JSON serialization failed");
            return -1;
        }
        if (jsonData.length + 1 > out_len) {
            write_err(err_buf, err_len, @"Probe output exceeded buffer");
            return -1;
        }
        memcpy(out_json, jsonData.bytes, jsonData.length);
        out_json[jsonData.length] = '\0';
        return 0;
    }
}

// Immediate main-thread macOS Taptic Engine feedback (`NSHapticFeedbackPerformanceTimeNow`).
// Called directly from Rust without awaiting plugin capability lookups so physical
// trackpad clicks fire inside the user's pointerdown gesture window.
int siren_haptic_perform_diag(uint64_t pattern) {
    NSHapticFeedbackPattern p = NSHapticFeedbackPatternGeneric;
    switch (pattern) {
        case 0: p = NSHapticFeedbackPatternAlignment; break;
        case 1: p = NSHapticFeedbackPatternLevelChange; break;
        default: p = NSHapticFeedbackPatternGeneric; break;
    }
    __block int flags = 0;
    dispatch_block_t fire = ^{
        @autoreleasepool {
            if ([NSApp isActive]) flags |= 1;
            if ([NSApp keyWindow] != nil) flags |= 2;
            [[NSHapticFeedbackManager defaultPerformer]
                performFeedbackPattern:p
                       performanceTime:NSHapticFeedbackPerformanceTimeNow];
        }
    };
    if ([NSThread isMainThread]) {
        fire();
    } else {
        dispatch_sync(dispatch_get_main_queue(), fire);
    }
    return flags;
}

void siren_haptic_perform(uint64_t pattern) {
    (void)siren_haptic_perform_diag(pattern);
}

// ── Native macOS CoreAudio System Output Volume & Mute ──

static AudioDeviceID get_default_output_device(void) {
    AudioDeviceID device = kAudioObjectUnknown;
    UInt32 size = sizeof(device);
    AudioObjectPropertyAddress addr = {
        kAudioHardwarePropertyDefaultOutputDevice,
        kAudioObjectPropertyScopeGlobal,
        kAudioObjectPropertyElementMain
    };
    OSStatus status = AudioObjectGetPropertyData(
        kAudioObjectSystemObject, &addr, 0, NULL, &size, &device
    );
    return (status == noErr) ? device : kAudioObjectUnknown;
}

static bool get_output_volume_scalar(AudioDeviceID device, Float32 *out_vol) {
    UInt32 size = sizeof(Float32);
    AudioObjectPropertyAddress virtual_addr = {
        kAudioHardwareServiceDeviceProperty_VirtualMainVolume,
        kAudioDevicePropertyScopeOutput,
        kAudioObjectPropertyElementMain
    };
    if (AudioObjectHasProperty(device, &virtual_addr)) {
        if (AudioObjectGetPropertyData(device, &virtual_addr, 0, NULL, &size, out_vol) == noErr) {
            return true;
        }
    }
    UInt32 channels[3] = { kAudioObjectPropertyElementMain, 1, 2 };
    for (int i = 0; i < 3; i++) {
        AudioObjectPropertyAddress addr = {
            kAudioDevicePropertyVolumeScalar,
            kAudioDevicePropertyScopeOutput,
            channels[i]
        };
        if (AudioObjectHasProperty(device, &addr)) {
            size = sizeof(Float32);
            if (AudioObjectGetPropertyData(device, &addr, 0, NULL, &size, out_vol) == noErr) {
                return true;
            }
        }
    }
    return false;
}

static bool set_output_volume_scalar(AudioDeviceID device, Float32 vol) {
    if (vol < 0.0f) vol = 0.0f;
    if (vol > 1.0f) vol = 1.0f;
    AudioObjectPropertyAddress virtual_addr = {
        kAudioHardwareServiceDeviceProperty_VirtualMainVolume,
        kAudioDevicePropertyScopeOutput,
        kAudioObjectPropertyElementMain
    };
    if (AudioObjectHasProperty(device, &virtual_addr)) {
        if (AudioObjectSetPropertyData(device, &virtual_addr, 0, NULL, sizeof(vol), &vol) == noErr) {
            return true;
        }
    }
    bool wrote = false;
    UInt32 channels[3] = { kAudioObjectPropertyElementMain, 1, 2 };
    for (int i = 0; i < 3; i++) {
        AudioObjectPropertyAddress addr = {
            kAudioDevicePropertyVolumeScalar,
            kAudioDevicePropertyScopeOutput,
            channels[i]
        };
        Boolean settable = false;
        if (AudioObjectHasProperty(device, &addr) &&
            AudioObjectIsPropertySettable(device, &addr, &settable) == noErr &&
            settable) {
            if (AudioObjectSetPropertyData(device, &addr, 0, NULL, sizeof(vol), &vol) == noErr) {
                wrote = true;
            }
        }
    }
    return wrote;
}

int32_t siren_audio_get_volume(int32_t *out_percent, int32_t *out_muted) {
    AudioDeviceID device = get_default_output_device();
    if (device == kAudioObjectUnknown) return -1;

    Float32 vol = 0.0f;
    if (!get_output_volume_scalar(device, &vol)) return -1;
    if (vol < 0.0f) vol = 0.0f;
    if (vol > 1.0f) vol = 1.0f;
    if (out_percent) *out_percent = (int32_t)lroundf(vol * 100.0f);

    UInt32 muted = 0;
    UInt32 size = sizeof(muted);
    AudioObjectPropertyAddress mute_addr = {
        kAudioDevicePropertyMute,
        kAudioDevicePropertyScopeOutput,
        kAudioObjectPropertyElementMain
    };
    if (AudioObjectHasProperty(device, &mute_addr)) {
        AudioObjectGetPropertyData(device, &mute_addr, 0, NULL, &size, &muted);
    }
    if (out_muted) *out_muted = muted ? 1 : 0;
    return 0;
}

int32_t siren_audio_set_mute(int32_t muted) {
    AudioDeviceID device = get_default_output_device();
    if (device == kAudioObjectUnknown) return -1;
    UInt32 m = muted ? 1 : 0;
    AudioObjectPropertyAddress mute_addr = {
        kAudioDevicePropertyMute,
        kAudioDevicePropertyScopeOutput,
        kAudioObjectPropertyElementMain
    };
    Boolean settable = false;
    if (AudioObjectHasProperty(device, &mute_addr) &&
        AudioObjectIsPropertySettable(device, &mute_addr, &settable) == noErr &&
        settable) {
        return AudioObjectSetPropertyData(device, &mute_addr, 0, NULL, sizeof(m), &m) == noErr ? 0 : -1;
    }
    return -1;
}

int32_t siren_audio_set_volume(int32_t percent) {
    AudioDeviceID device = get_default_output_device();
    if (device == kAudioObjectUnknown) return -1;
    if (percent < 0) percent = 0;
    if (percent > 100) percent = 100;
    if (!set_output_volume_scalar(device, (Float32)percent / 100.0f)) return -1;
    if (percent > 0) {
        // Only issue the mute write if actually muted (avoids doubling BT CoreAudio IPC per tick).
        UInt32 muted = 0;
        UInt32 size = sizeof(muted);
        AudioObjectPropertyAddress mute_addr = {
            kAudioDevicePropertyMute,
            kAudioDevicePropertyScopeOutput,
            kAudioObjectPropertyElementMain
        };
        if (AudioObjectHasProperty(device, &mute_addr) &&
            AudioObjectGetPropertyData(device, &mute_addr, 0, NULL, &size, &muted) == noErr &&
            muted != 0) {
            UInt32 off = 0;
            AudioObjectSetPropertyData(device, &mute_addr, 0, NULL, sizeof(off), &off);
        }
    }
    return 0;
}
