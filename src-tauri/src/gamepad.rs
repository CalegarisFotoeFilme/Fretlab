//! Controles de videogame lidos pelo próprio app (gilrs): o motor web do Mac (WebKit) não repassa
//! controles para a página. Os eventos vão para a janela principal no formato "standard" da
//! Gamepad API (botões 0..16, eixos 0..3 com Y para baixo positivo), para o Synth Lab tratar igual.

use std::sync::Mutex;
use std::time::Duration;

use gilrs::{Axis, Button, EventType, Gilrs};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, State};

#[derive(Default)]
pub struct Pads(pub Mutex<Vec<PadInfo>>);

#[derive(Clone, Serialize)]
pub struct PadInfo {
    pub id: usize,
    pub name: String,
}

#[derive(Clone, Serialize)]
struct PadEvent {
    id: usize,
    /// "button" | "axis"
    kind: &'static str,
    code: u8,
    value: f32,
}

/// Índice do botão no mapeamento "standard" (o mesmo da Gamepad API).
fn button_code(b: Button) -> Option<u8> {
    Some(match b {
        Button::South => 0,
        Button::East => 1,
        Button::West => 2,
        Button::North => 3,
        Button::LeftTrigger => 4,
        Button::RightTrigger => 5,
        Button::LeftTrigger2 => 6,
        Button::RightTrigger2 => 7,
        Button::Select => 8,
        Button::Start => 9,
        Button::LeftThumb => 10,
        Button::RightThumb => 11,
        Button::DPadUp => 12,
        Button::DPadDown => 13,
        Button::DPadLeft => 14,
        Button::DPadRight => 15,
        Button::Mode => 16,
        _ => return None,
    })
}

/// Eixos: 0/1 analógico esquerdo, 2/3 direito. Y invertido (no gilrs, para cima é positivo).
fn axis(a: Axis, v: f32) -> Option<(u8, f32)> {
    Some(match a {
        Axis::LeftStickX => (0, v),
        Axis::LeftStickY => (1, -v),
        Axis::RightStickX => (2, v),
        Axis::RightStickY => (3, -v),
        _ => return None,
    })
}

fn list(g: &Gilrs) -> Vec<PadInfo> {
    g.gamepads().map(|(id, p)| PadInfo { id: id.into(), name: p.name().to_string() }).collect()
}

/// Lê os controles numa thread própria e manda os eventos para a janela principal.
pub fn spawn(app: AppHandle) {
    std::thread::spawn(move || {
        let mut g = match Gilrs::new() {
            Ok(g) => g,
            Err(e) => {
                log::error!("controles: não foi possível iniciar o gilrs: {e}");
                return;
            }
        };
        let first = list(&g);
        log::info!("controles conectados: {:?}", first.iter().map(|p| p.name.clone()).collect::<Vec<_>>());
        *app.state::<Pads>().0.lock().unwrap() = first.clone();
        let _ = app.emit_to("main", "gamepads", first);
        loop {
            while let Some(ev) = g.next_event() {
                let id: usize = ev.id.into();
                let out = match ev.event {
                    EventType::ButtonChanged(b, v, _) => button_code(b).map(|code| PadEvent { id, kind: "button", code, value: v }),
                    EventType::AxisChanged(a, v, _) => axis(a, v).map(|(code, value)| PadEvent { id, kind: "axis", code, value }),
                    EventType::Connected | EventType::Disconnected => {
                        let l = list(&g);
                        log::info!("controles agora: {:?}", l.iter().map(|p| p.name.clone()).collect::<Vec<_>>());
                        *app.state::<Pads>().0.lock().unwrap() = l.clone();
                        let _ = app.emit_to("main", "gamepads", l);
                        None
                    }
                    _ => None,
                };
                if let Some(e) = out {
                    let _ = app.emit_to("main", "gamepad", e);
                }
            }
            std::thread::sleep(Duration::from_millis(3));
        }
    });
}

/// Controles conectados agora (para o seletor da tela).
#[tauri::command]
pub fn gamepads(pads: State<Pads>) -> Vec<PadInfo> {
    pads.0.lock().unwrap().clone()
}
