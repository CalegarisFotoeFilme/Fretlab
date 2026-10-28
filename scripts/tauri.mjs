// Roda o CLI do Tauri com o Rust (~/.cargo/bin) no PATH, no Mac e no Windows.
// (os scripts antigos usavam PATH=... tauri, sintaxe que só funciona em shell Unix)
import { spawn } from 'node:child_process'
import { cpSync, existsSync, readFileSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, join } from 'node:path'

const env = { ...process.env }
const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
env[key] = [join(homedir(), '.cargo', 'bin'), env[key]].filter(Boolean).join(delimiter)

// atualizações assinadas: a chave privada fica fora do repositório (no CI vem dos segredos do GitHub)
const keyFile = join(homedir(), '.tauri', 'fretlab.key')
if (!env.TAURI_SIGNING_PRIVATE_KEY && existsSync(keyFile)) {
  env.TAURI_SIGNING_PRIVATE_KEY = readFileSync(keyFile, 'utf8')
  env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ??= ''
}

const args = process.argv.slice(2)
const child = spawn('npx', ['tauri', ...args], { stdio: 'inherit', env, shell: process.platform === 'win32' })
child.on('exit', (code) => {
  // Mac: build local substitui o FretLab em Aplicativos (é o que fica no Dock), se ele estiver lá
  const app = '/Applications/FretLab.app'
  if (code === 0 && process.platform === 'darwin' && args[0] === 'build' && args.length === 1 && existsSync(app)) {
    rmSync(app, { recursive: true, force: true })
    cpSync('src-tauri/target/release/bundle/macos/FretLab.app', app, { recursive: true })
    console.log('FretLab atualizado em Aplicativos.')
  }
  process.exit(code ?? 1)
})
