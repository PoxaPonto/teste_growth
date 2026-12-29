import { useCallback, useEffect, useRef, useState } from 'react'

/** Repete uma consulta, sem sobrepor chamadas. Mantem o ultimo dado se uma falhar. */
export function usarConsulta<T>(buscar: () => Promise<T>, intervalo: (dado: T | null) => number | null, chave: string) {
  const [dado, setDado] = useState<T | null>(null)
  const [erro, setErro] = useState<unknown>(null)
  const atual = useRef({ buscar, intervalo })
  atual.current = { buscar, intervalo }
  const agora = useRef<() => void>(() => {})

  useEffect(() => {
    let vivo = true
    let rodando = false
    let pedir = false
    let relogio: number | undefined
    setDado(null)
    setErro(null)
    async function rodar() {
      clearTimeout(relogio)
      if (rodando) { pedir = true; return }
      rodando = true
      let ultimo: T | null = null
      let falhou = false
      try {
        ultimo = await atual.current.buscar()
        if (vivo) { setDado(ultimo); setErro(null) }
      } catch (e) {
        falhou = true
        if (vivo) setErro(e)
      }
      rodando = false
      if (!vivo) return
      if (pedir) { pedir = false; void rodar(); return }
      const espera = falhou ? 3000 : atual.current.intervalo(ultimo)
      if (espera !== null) relogio = window.setTimeout(rodar, espera)
    }
    agora.current = () => void rodar()
    void rodar()
    return () => { vivo = false; clearTimeout(relogio) }
  }, [chave])

  return { dado, erro, atualizar: useCallback(() => agora.current(), []) }
}
