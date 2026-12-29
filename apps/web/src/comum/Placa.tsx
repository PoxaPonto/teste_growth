/** Placa no padrao Mercosul: identifica o veiculo do jeito que o dono reconhece. */
export const Placa = ({ placa }: { placa: string }) => (
  <span className="placa"><span aria-hidden="true">BRASIL</span><b>{placa}</b></span>
)
