# Firmwares do M-VAVE FM-1 (motores do Synth Lab)

Os arquivos `.wasm` desta pasta são firmwares de código aberto para o sintetizador M-VAVE FM-1, compilados
para WebAssembly pelos próprios projetos, sem alteração. Ambos são licenciados sob a **GNU GPL versão 3**
(texto completo em `LICENSE`, na raiz do FretLab).

| Arquivo | Projeto | Autor | Código-fonte correspondente |
|---|---|---|---|
| `obervave.wasm` | OberVave | zvenson | https://github.com/zvenson/obervave, commit `230af04fdd4b14d275f154dc1bf30ed9d0bed1b3` (`docs/sim/obervave.wasm`, gerado por `web/sim/build.sh`) |
| `fmini.wasm` | FMini-1 (sobre o Felucca, de Leo Kuroshita / Hügelton Instruments; motores Felucca-Engines, MIT) | Ruppert | https://github.com/ruppert/fmini-1, commit `193f47f39cccb9e6f3b45ba98399faa5031bc9a3` (`docs/emu/felucca.wasm`, gerado por `web/emu/build.sh`) |

Os nomes dos programas de fábrica em `src/synth/fm1Presets.ts` vêm das tabelas desses projetos
(`firmware/src/obv_patches.h` e `firmware/src/eng_fmini_presets.h`).

O FretLab inteiro é distribuído sob a GPL-3.0 (ver `LICENSE`).
