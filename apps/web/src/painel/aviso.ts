import { useEffect, useRef, useState } from 'react'

interface Item { id: string; modo: string; sem_resposta: number; ultima_do_associado: number }
const CHAVE = 'som-do-painel'
let audio: AudioContext | undefined

function tocar() {
  try {
    audio ??= new AudioContext()
    // O navegador so libera som depois de um clique na pagina.
    if (audio.state === 'suspended') void audio.resume()
    for (const [i, frequencia] of [660, 880].entries()) {
      const inicio = audio.currentTime + i * 0.16
      const nota = audio.createOscillator()
      const volume = audio.createGain()
      nota.frequency.value = frequencia
      volume.gain.setValueAtTime(0.15, inicio)
      volume.gain.exponentialRampToValueAtTime(0.001, inicio + 0.15)
      nota.connect(volume).connect(audio.destination)
      nota.start(inicio)
      nota.stop(inicio + 0.16)
    }
  } catch { /* sem audio, o contador e o destaque continuam avisando */ }
}

/** Som quando alguem entra na fila ou escreve, e contador no titulo da aba. */
export function usarAviso(itens: Item[] | null, aberta: string | null) {
  const [ligado, setLigado] = useState(() => localStorage.getItem(CHAVE) !== 'nao')
  const vistos = useRef<Map<string, number> | null>(null)

  useEffect(() => {
    if (!itens) return
    const antes = vistos.current
    vistos.current = new Map(itens.map((i) => [i.id, i.ultima_do_associado]))
    // Na primeira carga nada e novidade.
    const novidade = antes && itens.some((i) => {
      const lendo = i.id === aberta && document.hasFocus()
      return !antes.has(i.id) ? i.modo === 'fila' : !lendo && i.sem_resposta > 0 && i.ultima_do_associado > antes.get(i.id)!
    })
    if (novidade && ligado) tocar()
  }, [itens])

  const esperando = itens?.filter((i) => i.modo === 'fila' || i.sem_resposta > 0).length ?? 0
  useEffect(() => {
    const titulo = document.title
    document.title = `${esperando ? `(${esperando}) ` : ''}Atendimento`
    return () => { document.title = titulo }
  }, [esperando])

  function alternar() {
    const novo = !ligado
    localStorage.setItem(CHAVE, novo ? 'sim' : 'nao')
    setLigado(novo)
    if (novo) tocar()
  }
  return { ligado, alternar }
}
