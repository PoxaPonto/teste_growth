import { lookup as resolver } from 'node:dns'
import { BlockList, isIP, type LookupFunction } from 'node:net'
import { Agent, fetch as buscar } from 'undici'

const internos = new BlockList()
for (const [rede, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24],
  ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) internos.addSubnet(rede, bits, 'ipv4')
// IPv6 publico fica em 2000::/3; o resto e interno, reservado ou uma traducao de IPv4.
const publicos6 = new BlockList()
publicos6.addSubnet('2000::', 3, 'ipv6')
for (const [rede, bits] of [['2001:db8::', 32], ['2002::', 16], ['2001::', 32]] as const) internos.addSubnet(rede, bits, 'ipv6')

export function ipPublico(ip: string) {
  const versao = isIP(ip)
  if (versao === 4) return !internos.check(ip, 'ipv4')
  return versao === 6 && publicos6.check(ip, 'ipv6') && !internos.check(ip, 'ipv6')
}

/** Endereco externo e com HTTPS. Devolve a URL sem barra no fim, ou null. */
export function urlExterna(texto: string) {
  let u: URL
  try { u = new URL(texto) } catch { return null }
  const host = u.hostname.replace(/^\[|\]$/g, '')
  const nomeInterno = !isIP(host) && (!host.includes('.') || /\.(localhost|local|internal|lan|home|corp)\.?$/i.test(host))
  if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash || nomeInterno || (isIP(host) && !ipPublico(host))) return null
  return u.href.replace(/\/+$/, '')
}

/** Confere o IP no momento da conexao: um nome publico pode apontar para a rede interna. */
export const resolverSoPublico: LookupFunction = (host, opcoes, pronto) => {
  resolver(host, { ...opcoes, all: true }, (erro, enderecos) => {
    if (erro) return pronto(erro, '', 4)
    if (!enderecos.length || !enderecos.every((e) => ipPublico(e.address))) {
      return pronto(Object.assign(new Error('endereco interno recusado'), { code: 'EINTERNO' }), '', 4)
    }
    if (opcoes.all) return pronto(null, enderecos)
    pronto(null, enderecos[0]!.address, enderecos[0]!.family)
  })
}

const agente = new Agent({ connect: { lookup: resolverSoPublico } })
/** `fetch` que so alcanca a internet e nao segue redirecionamento, para a chave nao ir a outro lugar. */
export const fetchExterno = ((url: string, opcoes: object) =>
  buscar(url, { ...opcoes, redirect: 'error', dispatcher: agente })) as unknown as typeof fetch
