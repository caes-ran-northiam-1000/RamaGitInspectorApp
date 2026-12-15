//! Keychain round trip. Touches the real system keychain, so it is ignored by
//! default and runs only on macOS with `cargo test -p rama-core --test keychain -- --ignored`.

#[cfg(target_os = "macos")]
#[test]
#[ignore = "touches the real macOS Keychain; run with --ignored on a Mac"]
fn token_round_trip_through_keychain() {
    use rama_core::github::token::{KeyringTokenStore, TokenStore};
    let store = KeyringTokenStore::new();
    let fake = "ghu_test_0000000000000000000000000000000000";
    store.set(fake).expect("keychain write");
    assert_eq!(store.get().expect("keychain read").as_deref(), Some(fake));
    store.clear().expect("keychain clear");
    assert_eq!(store.get().expect("keychain read after clear"), None);
}
