//! Keeps what must not lie around in plain text: the signed-in account and an unpaid order.
//! The content is up to the frontend; only the Windows user who saved it can read it.

use super::home;
use crate::utils::dirs;
use anyhow::Result;
use clash_verge_logging::{Type, logging};
use std::{io::ErrorKind, path::PathBuf};

fn file() -> Result<PathBuf> {
    Ok(dirs::app_home_dir()?.join(home::SECRETS_FILE))
}

/// `None` when there is nothing, or nothing that can be read here (copied from another computer).
pub fn load() -> Result<Option<String>> {
    let file = file()?;
    if !file.exists()
        && let Some(previous) = home::shared_file(home::SECRETS_FILE)
        && let Err(error) = std::fs::rename(previous, &file)
        && error.kind() != ErrorKind::NotFound
    {
        logging!(warn, Type::File, "saved account can't be taken over: {error}");
    }
    let sealed = match std::fs::read(file) {
        Ok(sealed) => sealed,
        Err(error) if error.kind() == ErrorKind::NotFound => return Ok(None),
        Err(error) => return Err(error.into()),
    };
    match cipher::open(&sealed).and_then(|plain| Ok(String::from_utf8(plain)?)) {
        Ok(text) => Ok(Some(text)),
        Err(error) => {
            logging!(warn, Type::File, "saved account can't be decrypted: {error:#}");
            Ok(None)
        }
    }
}

/// An empty text removes the file.
pub fn save(text: &str) -> Result<()> {
    let file = file()?;
    if text.is_empty() {
        return match std::fs::remove_file(file) {
            Err(error) if error.kind() != ErrorKind::NotFound => Err(error.into()),
            _ => Ok(()),
        };
    }
    // Replaced in one step: a crash in between must not lose an order that has been paid.
    let fresh = file.with_extension("tmp");
    std::fs::write(&fresh, cipher::seal(text.as_bytes())?)?;
    Ok(std::fs::rename(fresh, file)?)
}

#[cfg(windows)]
mod cipher {
    //! Windows' own data protection, with a key that belongs to the signed-in Windows user.

    use anyhow::Result;
    use windows_sys::Win32::{
        Foundation::LocalFree,
        Security::Cryptography::{CRYPT_INTEGER_BLOB, CRYPTPROTECT_UI_FORBIDDEN, CryptProtectData, CryptUnprotectData},
    };

    pub fn seal(plain: &[u8]) -> Result<Vec<u8>> {
        let input = blob(plain)?;
        let mut output = CRYPT_INTEGER_BLOB::default();
        // SAFETY: `input` points to `plain`, which is only read and outlives the call.
        let done = unsafe {
            CryptProtectData(
                &input,
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        take(done, &output)
    }

    pub fn open(sealed: &[u8]) -> Result<Vec<u8>> {
        let input = blob(sealed)?;
        let mut output = CRYPT_INTEGER_BLOB::default();
        // SAFETY: `input` points to `sealed`, which is only read and outlives the call.
        let done = unsafe {
            CryptUnprotectData(
                &input,
                std::ptr::null_mut(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        };
        take(done, &output)
    }

    fn blob(bytes: &[u8]) -> Result<CRYPT_INTEGER_BLOB> {
        Ok(CRYPT_INTEGER_BLOB {
            cbData: u32::try_from(bytes.len())?,
            pbData: bytes.as_ptr().cast_mut(),
        })
    }

    /// Copies the result and releases the memory that Windows allocated for it.
    fn take(done: windows_sys::core::BOOL, output: &CRYPT_INTEGER_BLOB) -> Result<Vec<u8>> {
        if done == 0 || output.pbData.is_null() {
            return Err(std::io::Error::last_os_error().into());
        }
        // SAFETY: after success `output` describes a buffer from Windows that belongs to the caller.
        let bytes = unsafe { std::slice::from_raw_parts(output.pbData, output.cbData as usize) }.to_vec();
        // SAFETY: the buffer was allocated by Windows with `LocalAlloc` and isn't used any more.
        unsafe { LocalFree(output.pbData.cast()) };
        Ok(bytes)
    }
}

#[cfg(not(windows))]
mod cipher {
    use crate::config::{decrypt_data, encrypt_data};
    use anyhow::{Result, anyhow};

    pub fn seal(plain: &[u8]) -> Result<Vec<u8>> {
        let sealed = encrypt_data(std::str::from_utf8(plain)?).map_err(|error| anyhow!("{error}"))?;
        Ok(sealed.into_bytes())
    }

    pub fn open(sealed: &[u8]) -> Result<Vec<u8>> {
        let plain = decrypt_data(std::str::from_utf8(sealed)?).map_err(|error| anyhow!("{error}"))?;
        Ok(plain.into_bytes())
    }
}
