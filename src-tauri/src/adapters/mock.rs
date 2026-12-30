use std::thread;
use std::time::Duration;

use super::{
    AdapterError, AncMode, DeviceInfo, HeadphoneAdapter, EQ_BAND_COUNT, EQ_MAX_DB, EQ_MIN_DB,
};

const DEFAULT_LATENCY: Duration = Duration::from_millis(100);

fn build_mock_device(device_id: &str) -> Result<DeviceInfo, AdapterError> {
    match device_id {
        "space-q45" => Ok(DeviceInfo {
            name: "Soundcore Space Q45".to_string(),
            model: "A3040".to_string(),
            battery_left: 85,
            battery_right: 85,
            battery_case: None,
            is_connected: true,
            firmware: "04.06".to_string(),
        }),
        "liberty-4-nc" => Ok(DeviceInfo {
            name: "Soundcore Liberty 4 NC".to_string(),
            model: "A3947".to_string(),
            battery_left: 92,
            battery_right: 88,
            battery_case: Some(74),
            is_connected: true,
            firmware: "03.85".to_string(),
        }),
        "life-q30" => Ok(DeviceInfo {
            name: "Soundcore Life Q30".to_string(),
            model: "A3028".to_string(),
            battery_left: 68,
            battery_right: 68,
            battery_case: None,
            is_connected: true,
            firmware: "02.40".to_string(),
        }),
        "q20i" => Ok(DeviceInfo {
            name: "Soundcore Q20i".to_string(),
            model: "A3004".to_string(),
            battery_left: 76,
            battery_right: 76,
            battery_case: None,
            is_connected: true,
            firmware: "01.58".to_string(),
        }),
        other => Err(AdapterError::UnknownDevice(other.to_string())),
    }
}

/// In-memory mock simulating Soundcore headsets over Bluetooth.
///
/// Mutating commands sleep for a short duration (100 ms by default) so the
/// UI can exercise realistic pending states before real hardware is wired up.
pub struct MockSoundcoreAdapter {
    info: DeviceInfo,
    anc_mode: AncMode,
    eq_bands: Vec<i8>,
    simulated_latency: Duration,
}

impl MockSoundcoreAdapter {
    pub fn new() -> Self {
        Self::with_latency(DEFAULT_LATENCY)
    }

    pub fn with_latency(simulated_latency: Duration) -> Self {
        Self {
            info: build_mock_device("space-q45").expect("default mock device must exist"),
            anc_mode: AncMode::Normal,
            eq_bands: vec![0; EQ_BAND_COUNT],
            simulated_latency,
        }
    }

    fn ensure_connected(&self) -> Result<(), AdapterError> {
        if self.info.is_connected {
            Ok(())
        } else {
            Err(AdapterError::Disconnected)
        }
    }

    fn simulate_delay(&self) {
        if !self.simulated_latency.is_zero() {
            thread::sleep(self.simulated_latency);
        }
    }
}

impl Default for MockSoundcoreAdapter {
    fn default() -> Self {
        Self::new()
    }
}

impl HeadphoneAdapter for MockSoundcoreAdapter {
    fn get_device_info(&self) -> Result<DeviceInfo, AdapterError> {
        Ok(self.info.clone())
    }

    fn get_anc_mode(&self) -> Result<AncMode, AdapterError> {
        Ok(self.anc_mode)
    }

    fn set_anc_mode(&mut self, mode: AncMode) -> Result<(), AdapterError> {
        self.ensure_connected()?;
        self.simulate_delay();
        self.anc_mode = mode;
        Ok(())
    }

    fn get_eq(&self) -> Result<Vec<i8>, AdapterError> {
        Ok(self.eq_bands.clone())
    }

    fn set_eq(&mut self, bands: Vec<i8>) -> Result<(), AdapterError> {
        self.ensure_connected()?;

        if bands.len() != EQ_BAND_COUNT {
            return Err(AdapterError::InvalidEqBands(format!(
                "expected {EQ_BAND_COUNT} bands, received {}",
                bands.len()
            )));
        }

        for (index, &gain) in bands.iter().enumerate() {
            if !(EQ_MIN_DB..=EQ_MAX_DB).contains(&gain) {
                return Err(AdapterError::InvalidEqBands(format!(
                    "band {index} gain {gain} dB out of range ({EQ_MIN_DB}..={EQ_MAX_DB})"
                )));
            }
        }

        self.simulate_delay();
        self.eq_bands = bands;
        Ok(())
    }

    fn toggle_connection(&mut self) -> Result<bool, AdapterError> {
        self.simulate_delay();
        self.info.is_connected = !self.info.is_connected;
        Ok(self.info.is_connected)
    }

    fn select_device(&mut self, device_id: &str) -> Result<DeviceInfo, AdapterError> {
        let next_info = build_mock_device(device_id)?;
        self.simulate_delay();
        self.info = next_info.clone();
        Ok(next_info)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn fast_mock() -> MockSoundcoreAdapter {
        MockSoundcoreAdapter::with_latency(Duration::ZERO)
    }

    #[test]
    fn initializes_with_expected_space_q45_defaults() {
        let adapter = fast_mock();
        let info = adapter.get_device_info().unwrap();

        assert_eq!(info.name, "Soundcore Space Q45");
        assert_eq!(info.model, "A3040");
        assert_eq!(info.battery_left, 85);
        assert_eq!(info.battery_right, 85);
        assert_eq!(info.battery_case, None);
        assert!(info.is_connected);
        assert_eq!(adapter.get_anc_mode().unwrap(), AncMode::Normal);
        assert_eq!(adapter.get_eq().unwrap(), vec![0; 8]);
    }

    #[test]
    fn updates_anc_mode_when_connected() {
        let mut adapter = fast_mock();
        adapter.set_anc_mode(AncMode::NoiseCanceling).unwrap();
        assert_eq!(adapter.get_anc_mode().unwrap(), AncMode::NoiseCanceling);

        adapter.set_anc_mode(AncMode::Transparency).unwrap();
        assert_eq!(adapter.get_anc_mode().unwrap(), AncMode::Transparency);
    }

    #[test]
    fn validates_and_persists_eq_bands() {
        let mut adapter = fast_mock();
        let bands = vec![4, 3, 1, 0, -1, 2, 3, 4];

        adapter.set_eq(bands.clone()).unwrap();
        assert_eq!(adapter.get_eq().unwrap(), bands);
    }

    #[test]
    fn rejects_invalid_eq_length_and_range() {
        let mut adapter = fast_mock();

        assert!(matches!(
            adapter.set_eq(vec![0, 1, 2]),
            Err(AdapterError::InvalidEqBands(_))
        ));

        assert!(matches!(
            adapter.set_eq(vec![0, 0, 0, 0, 0, 0, 0, 13]),
            Err(AdapterError::InvalidEqBands(_))
        ));

        assert!(matches!(
            adapter.set_eq(vec![-13, 0, 0, 0, 0, 0, 0, 0]),
            Err(AdapterError::InvalidEqBands(_))
        ));
    }

    #[test]
    fn blocks_writes_while_disconnected() {
        let mut adapter = fast_mock();
        assert!(!adapter.toggle_connection().unwrap());

        assert_eq!(
            adapter.set_anc_mode(AncMode::NoiseCanceling),
            Err(AdapterError::Disconnected)
        );
        assert_eq!(
            adapter.set_eq(vec![1; 8]),
            Err(AdapterError::Disconnected)
        );

        assert!(adapter.toggle_connection().unwrap());
        assert!(adapter.set_anc_mode(AncMode::NoiseCanceling).is_ok());
    }

    #[test]
    fn switches_between_mock_device_profiles() {
        let mut adapter = fast_mock();
        let buds = adapter.select_device("liberty-4-nc").unwrap();
        assert_eq!(buds.model, "A3947");
        assert_eq!(buds.battery_case, Some(74));

        let q30 = adapter.select_device("life-q30").unwrap();
        assert_eq!(q30.model, "A3028");
        assert_eq!(q30.battery_case, None);

        let q20i = adapter.select_device("q20i").unwrap();
        assert_eq!(q20i.model, "A3004");
        assert_eq!(q20i.battery_left, 76);

        assert!(matches!(
            adapter.select_device("unknown-model"),
            Err(AdapterError::UnknownDevice(_))
        ));
    }
}
