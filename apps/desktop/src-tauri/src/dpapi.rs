//! Cifrado del archivo de credenciales en Windows, con DPAPI.
//!
//! Este archivo sólo existe para el caso en que **no hay llavero disponible**
//! (`secret.rs` cae a `credentials.json`). Los permisos `0600` que se usan en Unix no
//! existen en Windows.
//!
//! `CryptProtectData` ata el cifrado a la cuenta de usuario de Windows: otro usuario
//! de la misma máquina no puede descifrarlo, y una copia del archivo llevada a otra
//! computadora tampoco sirve. No protege contra código corriendo como ese mismo
//! usuario —nada del lado del cliente puede— pero sí contra los casos que importan:
//! el zip, el backup y la copia del directorio.

/// Marca al principio del archivo cifrado.
///
/// Permite distinguir un `credentials.json` viejo, en texto plano, de uno cifrado, y
/// migrar el primero sin que el usuario tenga que volver a pegar su credencial.
const MAGIC: &[u8] = b"VOICEDPAPI1\n";

#[cfg(windows)]
mod imp {
    use windows::Win32::Foundation::{HLOCAL, LocalFree};
    use windows::Win32::Security::Cryptography::{
        CRYPT_INTEGER_BLOB, CryptProtectData, CryptUnprotectData,
    };

    /// Envuelve un blob devuelto por DPAPI para liberarlo pase lo que pase.
    struct Blob(CRYPT_INTEGER_BLOB);

    impl Blob {
        fn bytes(&self) -> Vec<u8> {
            if self.0.pbData.is_null() {
                return Vec::new();
            }
            unsafe { std::slice::from_raw_parts(self.0.pbData, self.0.cbData as usize) }.to_vec()
        }
    }

    impl Drop for Blob {
        fn drop(&mut self) {
            if !self.0.pbData.is_null() {
                unsafe {
                    let _ = LocalFree(Some(HLOCAL(self.0.pbData as *mut _)));
                }
            }
        }
    }

    fn blob_of(data: &[u8]) -> CRYPT_INTEGER_BLOB {
        CRYPT_INTEGER_BLOB {
            cbData: data.len() as u32,
            pbData: data.as_ptr() as *mut u8,
        }
    }

    pub fn protect(plain: &[u8]) -> Result<Vec<u8>, String> {
        let mut output = Blob(CRYPT_INTEGER_BLOB::default());
        unsafe {
            CryptProtectData(
                &blob_of(plain),
                None,
                None,
                None,
                None,
                0,
                &mut output.0,
            )
        }
        .map_err(|e| format!("CryptProtectData falló: {e}"))?;

        Ok(output.bytes())
    }

    pub fn unprotect(encrypted: &[u8]) -> Result<Vec<u8>, String> {
        let mut output = Blob(CRYPT_INTEGER_BLOB::default());
        unsafe {
            CryptUnprotectData(
                &blob_of(encrypted),
                None,
                None,
                None,
                None,
                0,
                &mut output.0,
            )
        }
        .map_err(|e| format!("CryptUnprotectData falló: {e}"))?;

        Ok(output.bytes())
    }
}

/// Fuera de Windows no hay DPAPI: la protección la dan los permisos `0600` de Unix,
/// que `secret.rs` ya aplica.
#[cfg(not(windows))]
mod imp {
    pub fn protect(_claro: &[u8]) -> Result<Vec<u8>, String> {
        Err("DPAPI sólo existe en Windows".to_string())
    }

    pub fn unprotect(_cifrado: &[u8]) -> Result<Vec<u8>, String> {
        Err("DPAPI sólo existe en Windows".to_string())
    }
}

/// Cifra el contenido del archivo de credenciales, si la plataforma puede.
///
/// Devuelve `None` cuando no hay DPAPI —cualquier sistema que no sea Windows— para
/// que el llamador escriba en claro y confíe en los permisos del archivo.
pub fn encrypt(plain: &str) -> Option<Vec<u8>> {
    if !cfg!(windows) {
        return None;
    }

    match imp::protect(plain.as_bytes()) {
        Ok(encrypted) => {
            let mut output = MAGIC.to_vec();
            output.extend_from_slice(&encrypted);
            Some(output)
        }
        Err(e) => {
            // No es fatal: se cae a texto plano. Peor sería
            // no poder guardar la credencial.
            eprintln!("[dictarg] no se pudo cifrar credentials.json, queda en claro: {e}");
            None
        }
    }
}

/// Descifra lo leído del archivo.
///
/// Un archivo sin la marca es uno viejo, en texto plano: se devuelve tal cual, así
/// una instalación que ya venía funcionando no pierde su credencial al actualizar.
pub fn decrypt(raw: &[u8]) -> Option<String> {
    let Some(encrypted) = raw.strip_prefix(MAGIC) else {
        return String::from_utf8(raw.to_vec()).ok();
    };

    match imp::unprotect(encrypted) {
        Ok(plain) => String::from_utf8(plain).ok(),
        Err(e) => {
            eprintln!("[dictarg] no se pudo descifrar credentials.json: {e}");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_legacy_plain_text_file() {
        // Una instalación con el archivo viejo lo migra sin perder la credencial.
        let legacy = br#"{"groq-api-key":"secreto"}"#;
        assert_eq!(decrypt(legacy).as_deref(), Some(r#"{"groq-api-key":"secreto"}"#));
    }

    #[test]
    fn encrypted_output_hides_the_plain_text() {
        let Some(encrypted) = encrypt(r#"{"deepgram-api-key":"abc123"}"#) else {
            // Sin DPAPI no hay nada que verificar acá.
            return;
        };

        assert!(encrypted.starts_with(MAGIC));
        let as_text = String::from_utf8_lossy(&encrypted);
        assert!(!as_text.contains("abc123"), "la credencial quedó legible");
    }

    #[test]
    fn round_trip() {
        let original = r#"{"deepgram-api-key":"abc123","groq-api-key":"def456"}"#;
        let Some(encrypted) = encrypt(original) else { return };
        assert_eq!(decrypt(&encrypted).as_deref(), Some(original));
    }

    #[test]
    fn corrupt_data_does_not_panic() {
        let mut corrupt = MAGIC.to_vec();
        corrupt.extend_from_slice(b"esto no es un blob de DPAPI");
        assert_eq!(decrypt(&corrupt), None);
    }
}
