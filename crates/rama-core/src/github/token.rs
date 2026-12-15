//! Token storage. The OS keychain is the only persistent location for the token:
//! macOS Keychain, Windows Credential Manager, or Linux keyutils.

use crate::error::{CoreError, CoreResult, ErrorKind};
use std::sync::Mutex;

pub const SERVICE: &str = "com.ramagitinspectorapp.rama";
pub const ACCOUNT: &str = "github";

pub trait TokenStore: Send + Sync {
    fn get(&self) -> CoreResult<Option<String>>;
    fn set(&self, token: &str) -> CoreResult<()>;
    fn clear(&self) -> CoreResult<()>;
}

fn keychain_error(e: keyring::Error) -> CoreError {
    CoreError::new(
        ErrorKind::Permission,
        "The system keychain could not be used.",
    )
    .with_details(e.to_string())
    .with_actions([
        "Check that the app may access the keychain",
        "Sign in again",
    ])
}

pub struct KeyringTokenStore {
    service: String,
    account: String,
}

impl KeyringTokenStore {
    pub fn new() -> Self {
        Self {
            service: SERVICE.into(),
            account: ACCOUNT.into(),
        }
    }

    fn entry(&self) -> CoreResult<keyring::Entry> {
        keyring::Entry::new(&self.service, &self.account).map_err(keychain_error)
    }
}

impl Default for KeyringTokenStore {
    fn default() -> Self {
        Self::new()
    }
}

impl TokenStore for KeyringTokenStore {
    fn get(&self) -> CoreResult<Option<String>> {
        match self.entry()?.get_password() {
            Ok(token) => Ok(Some(token)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(keychain_error(e)),
        }
    }

    fn set(&self, token: &str) -> CoreResult<()> {
        self.entry()?.set_password(token).map_err(keychain_error)
    }

    fn clear(&self) -> CoreResult<()> {
        match self.entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(keychain_error(e)),
        }
    }
}

/// In-memory store for tests and for running without a keychain.
#[derive(Default)]
pub struct MemoryTokenStore {
    slot: Mutex<Option<String>>,
}

impl MemoryTokenStore {
    pub fn new() -> Self {
        Self::default()
    }
}

impl TokenStore for MemoryTokenStore {
    fn get(&self) -> CoreResult<Option<String>> {
        Ok(self.slot.lock().unwrap_or_else(|e| e.into_inner()).clone())
    }

    fn set(&self, token: &str) -> CoreResult<()> {
        *self.slot.lock().unwrap_or_else(|e| e.into_inner()) = Some(token.to_string());
        Ok(())
    }

    fn clear(&self) -> CoreResult<()> {
        *self.slot.lock().unwrap_or_else(|e| e.into_inner()) = None;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn memory_store_round_trip() {
        let store = MemoryTokenStore::new();
        assert_eq!(store.get().unwrap(), None);
        store.set("gho_abc").unwrap();
        assert_eq!(store.get().unwrap().as_deref(), Some("gho_abc"));
        store.clear().unwrap();
        assert_eq!(store.get().unwrap(), None);
    }
}
