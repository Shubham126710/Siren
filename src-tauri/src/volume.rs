//! Cross-platform OS output volume & mute control (CoreAudio on macOS,
//! IAudioEndpointVolume on Windows).

use serde::Serialize;

#[derive(Debug, Clone, Serialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct SystemVolumeState {
    pub volume: u8,
    pub muted: bool,
    pub available: bool,
}

pub fn clamp_volume_percent(value: i32) -> u8 {
    value.clamp(0, 100) as u8
}

#[cfg(target_os = "macos")]
extern "C" {
    fn siren_audio_get_volume(out_percent: *mut i32, out_muted: *mut i32) -> i32;
    fn siren_audio_set_volume(percent: i32) -> i32;
    fn siren_audio_set_mute(muted: i32) -> i32;
}

#[cfg(target_os = "macos")]
pub fn get_volume() -> SystemVolumeState {
    let mut percent: i32 = 0;
    let mut muted: i32 = 0;
    let rc = unsafe { siren_audio_get_volume(&mut percent, &mut muted) };
    if rc != 0 {
        return SystemVolumeState {
            volume: 0,
            muted: false,
            available: false,
        };
    }
    SystemVolumeState {
        volume: clamp_volume_percent(percent),
        muted: muted != 0,
        available: true,
    }
}

#[cfg(target_os = "macos")]
pub fn set_volume(percent: i32) -> Result<SystemVolumeState, String> {
    let clamped = clamp_volume_percent(percent);
    let rc = unsafe { siren_audio_set_volume(clamped as i32) };
    if rc != 0 {
        return Err("Active macOS output device does not support volume control.".to_string());
    }
    // Return target state directly (avoids a redundant CoreAudio read-back per drag tick).
    Ok(SystemVolumeState {
        volume: clamped,
        muted: clamped == 0,
        available: true,
    })
}

#[cfg(target_os = "macos")]
pub fn toggle_mute() -> Result<SystemVolumeState, String> {
    let current = get_volume();
    if !current.available {
        return Err("Active macOS output device does not support mute control.".to_string());
    }
    let next = !current.muted;
    let rc = unsafe { siren_audio_set_mute(if next { 1 } else { 0 }) };
    if rc != 0 {
        return Err("Failed to toggle mute on active macOS output device.".to_string());
    }
    Ok(SystemVolumeState {
        volume: current.volume,
        muted: next,
        available: true,
    })
}

#[cfg(target_os = "windows")]
fn with_endpoint_volume<T, F>(op: F) -> Result<T, String>
where
    F: FnOnce(&windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume) -> Result<T, String>,
{
    use windows::Win32::Media::Audio::Endpoints::IAudioEndpointVolume;
    use windows::Win32::Media::Audio::{
        eConsole, eRender, IMMDeviceEnumerator, MMDeviceEnumerator,
    };
    use windows::Win32::System::Com::{
        CoCreateInstance, CoInitializeEx, CLSCTX_ALL, COINIT_MULTITHREADED,
    };

    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL)
                .map_err(|e| format!("MMDeviceEnumerator failed: {e}"))?;
        let device = enumerator
            .GetDefaultAudioEndpoint(eRender, eConsole)
            .map_err(|e| format!("Default audio endpoint unavailable: {e}"))?;
        let endpoint: IAudioEndpointVolume = device
            .Activate(CLSCTX_ALL, None)
            .map_err(|e| format!("IAudioEndpointVolume unavailable: {e}"))?;
        op(&endpoint)
    }
}

#[cfg(target_os = "windows")]
pub fn get_volume() -> SystemVolumeState {
    let res = with_endpoint_volume(|ep| unsafe {
        let scalar = ep
            .GetMasterVolumeLevelScalar()
            .map_err(|e| format!("GetMasterVolumeLevelScalar failed: {e}"))?;
        let muted = ep
            .GetMute()
            .map_err(|e| format!("GetMute failed: {e}"))?
            .as_bool();
        Ok(SystemVolumeState {
            volume: clamp_volume_percent((scalar * 100.0).round() as i32),
            muted,
            available: true,
        })
    });
    res.unwrap_or(SystemVolumeState {
        volume: 0,
        muted: false,
        available: false,
    })
}

#[cfg(target_os = "windows")]
pub fn set_volume(percent: i32) -> Result<SystemVolumeState, String> {
    let clamped = clamp_volume_percent(percent);
    with_endpoint_volume(|ep| unsafe {
        ep.SetMasterVolumeLevelScalar((clamped as f32) / 100.0, std::ptr::null())
            .map_err(|e| format!("SetMasterVolumeLevelScalar failed: {e}"))?;
        if clamped > 0 {
            let _ = ep.SetMute(false, std::ptr::null());
        }
        Ok(())
    })?;
    Ok(get_volume())
}

#[cfg(target_os = "windows")]
pub fn toggle_mute() -> Result<SystemVolumeState, String> {
    let next = with_endpoint_volume(|ep| unsafe {
        let cur = ep
            .GetMute()
            .map_err(|e| format!("GetMute failed: {e}"))?
            .as_bool();
        let next = !cur;
        ep.SetMute(next, std::ptr::null())
            .map_err(|e| format!("SetMute failed: {e}"))?;
        Ok(next)
    })?;
    let mut state = get_volume();
    state.muted = next;
    Ok(state)
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn get_volume() -> SystemVolumeState {
    SystemVolumeState {
        volume: 0,
        muted: false,
        available: false,
    }
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn set_volume(_percent: i32) -> Result<SystemVolumeState, String> {
    Err("System volume control is not supported on this platform.".to_string())
}

#[cfg(not(any(target_os = "macos", target_os = "windows")))]
pub fn toggle_mute() -> Result<SystemVolumeState, String> {
    Err("System mute control is not supported on this platform.".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clamps_volume_bounds() {
        assert_eq!(clamp_volume_percent(-10), 0);
        assert_eq!(clamp_volume_percent(0), 0);
        assert_eq!(clamp_volume_percent(64), 64);
        assert_eq!(clamp_volume_percent(140), 100);
    }
}
