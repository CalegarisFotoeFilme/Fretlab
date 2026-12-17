// O webdx7 guarda dados em `AudioWorkletGlobalScope`; em motores onde esse nome não existe no
// escopo do worklet (WebKit), ele passa a ser o próprio escopo global.
if (typeof AudioWorkletGlobalScope === 'undefined') globalThis.AudioWorkletGlobalScope = globalThis
