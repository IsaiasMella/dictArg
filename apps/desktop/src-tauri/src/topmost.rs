//! Mantiene la pastilla arriba de todo (Windows).
//!
//! `alwaysOnTop` en `tauri.conf.json` no alcanza. Le pone a la ventana el estilo
//! `WS_EX_TOPMOST` una sola vez, al crearla, y Windows después la puede dejar caer
//! en el orden Z sin sacarle el estilo: queda tapada por ventanas comunes.
//!
//! Volver a llamar a `set_always_on_top(true)` no la arregla: Tauri compara contra
//! el estilo guardado, ve que no cambió y no hace nada. Hay que ir directo a
//! `SetWindowPos` con `HWND_TOPMOST`, que la sube de nuevo a la cima.
//!
//! Se hace cada vez que cambia la ventana de adelante, porque es justo cuando otra
//! ventana se le puede poner encima, y al empezar cada grabación desde
//! `place_pill`. Un hook de eventos y no un temporizador: si nadie cambia de
//! ventana no hay nada que corregir, y el hilo duerme en `GetMessageW`.

use std::sync::OnceLock;

use tauri::{AppHandle, Manager};

static APP: OnceLock<AppHandle> = OnceLock::new();

/// Sube la pastilla a la cima de las ventanas topmost, sin robarle el foco a nadie.
///
/// La ventana se busca cada vez en lugar de guardar el handle: `heartbeat` puede
/// recrearla y el handle viejo apuntaría a una ventana destruida.
#[cfg(target_os = "windows")]
pub fn raise_pill(app: &AppHandle) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::WindowsAndMessaging::{
        SetWindowPos, HWND_TOPMOST, SWP_ASYNCWINDOWPOS, SWP_NOACTIVATE, SWP_NOMOVE,
        SWP_NOOWNERZORDER, SWP_NOSIZE,
    };

    let Some(pill) = app.get_webview_window("pill") else {
        return;
    };
    let Ok(handle) = pill.hwnd() else {
        return;
    };
    // El `HWND` de Tauri puede venir de otra versión del crate `windows`.
    let hwnd = HWND(handle.0);

    // `SWP_ASYNCWINDOWPOS`: la ventana es del hilo principal, y sin esto el hook
    // esperaría a que ese hilo la atienda.
    unsafe {
        let _ = SetWindowPos(
            hwnd,
            Some(HWND_TOPMOST),
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_NOOWNERZORDER | SWP_ASYNCWINDOWPOS,
        );
    }
}

#[cfg(not(target_os = "windows"))]
pub fn raise_pill(_app: &AppHandle) {}

/// Engancha `raise_pill` a cada cambio de la ventana de adelante.
#[cfg(target_os = "windows")]
pub fn install(app: AppHandle) {
    use windows::Win32::Foundation::HWND;
    use windows::Win32::UI::Accessibility::{SetWinEventHook, HWINEVENTHOOK};
    use windows::Win32::UI::WindowsAndMessaging::{
        DispatchMessageW, GetMessageW, TranslateMessage, EVENT_SYSTEM_FOREGROUND, MSG,
        WINEVENT_OUTOFCONTEXT, WINEVENT_SKIPOWNPROCESS,
    };

    unsafe extern "system" fn proc(
        _hook: HWINEVENTHOOK,
        _event: u32,
        _hwnd: HWND,
        _object: i32,
        _child: i32,
        _thread: u32,
        _time: u32,
    ) {
        if let Some(app) = APP.get() {
            raise_pill(app);
        }
    }

    let _ = APP.set(app);

    // Igual que el hook de teclado: el callback llega por la cola de mensajes del
    // hilo que lo instaló, así que ese hilo tiene que bombear mensajes.
    std::thread::spawn(|| unsafe {
        let hook = SetWinEventHook(
            EVENT_SYSTEM_FOREGROUND,
            EVENT_SYSTEM_FOREGROUND,
            None,
            Some(proc),
            0,
            0,
            WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS,
        );
        if hook.is_invalid() {
            eprintln!("[dictarg] no se pudo vigilar la ventana de adelante; la pastilla puede quedar tapada");
            return;
        }

        let mut message = MSG::default();
        while GetMessageW(&mut message, None, 0, 0).as_bool() {
            let _ = TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    });
}

#[cfg(not(target_os = "windows"))]
pub fn install(app: AppHandle) {
    let _ = APP.set(app);
}
