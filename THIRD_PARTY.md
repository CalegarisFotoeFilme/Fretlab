# Terceiros

O FretLab é um projeto pessoal, sem fins comerciais, distribuído sob a **GNU GPL versão 3** (`LICENSE`), porque inclui os firmwares OberVave e FMini-1 (GPL-3.0). Todos os componentes abaixo têm licenças compatíveis com a GPL-3.0.

| Componente | Uso | Licença |
|---|---|---|
| [alphaTab](https://alphatab.net) (`@coderline/alphatab`) | renderizar/tocar Guitar Pro e MusicXML, exportar o MIDI convertido | MPL-2.0 |
| Fonte **Bravura** (SMuFL, distribuída com o alphaTab) | glifos de notação (alphaTab e pauta rítmica) | SIL OFL 1.1 |
| Soundfont **Sonivox** (distribuído com o alphaTab) | timbres do player | Apache-2.0 |
| [pitchy](https://github.com/ianprime0509/pitchy) | detecção de altura (McLeod Pitch Method) | MIT |
| [@tonejs/midi](https://github.com/Tonejs/Midi) | leitura de arquivos MIDI | MIT |
| [Dexie](https://dexie.org) | IndexedDB | Apache-2.0 |
| React, React Router, Zustand, Motion | interface | MIT |
| [Lucide](https://lucide.dev) | ícones | ISC |
| Tailwind CSS, Vite, vite-plugin-pwa | build e estilo | MIT |
| [webdx7](https://github.com/webaudiomodules/webdx7) (msfa, o motor do [Dexed](https://asb2m10.github.io/dexed/)) | motor DX7 do Synth Lab (`public/vendor/webdx7`) | MIT + Apache-2.0 |
| [OberVave](https://github.com/zvenson/obervave) | motor polifônico do Synth Lab (`public/vendor/fm1/obervave.wasm`; fontes em `public/vendor/fm1/NOTICE.md`) | GPL-3.0 |
| [FMini-1](https://github.com/ruppert/fmini-1) (sobre o Felucca; Felucca-Engines MIT) | motor Minimoog do Synth Lab (`public/vendor/fm1/fmini.wasm`) | GPL-3.0 |
| [gilrs](https://gitlab.com/gilrs-project/gilrs) | controles de videogame no app (Rust) | MIT/Apache-2.0 |
| Google Fonts: Big Shoulders Display, Atkinson Hyperlegible Next/Mono | tipografia | SIL OFL 1.1 |

## Conteúdo de terceiros

- **Songsterr**: o app não embute nem baixa nada do Songsterr. Ele só abre o site numa janela e importa os arquivos que você baixou com a sua assinatura. As tablaturas importadas ficam só no seu navegador e não vão para o repositório.
- **Livros citados em `docs/METODOLOGIA.md`**: usados como referência de abordagem. Nenhum texto foi reproduzido.
