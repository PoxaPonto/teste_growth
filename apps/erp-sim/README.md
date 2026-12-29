# Simulador do ERP

Segue os 7 endpoints do anexo A. Roda em http://127.0.0.1:3002 e a API só o acessa por HTTP.

## Associados fictícios

As datas são relativas ao dia do seed. `npm run seed` recria tudo.

| CPF | Nascimento | Nome | Cenário |
|---|---|---|---|
| 123.456.789-09 | 14/03/1985 | Marcos | Um boleto vencido |
| 987.654.321-00 | 02/09/1990 | Joana | Três vencidos com menos de 90 dias, pode parcelar |
| 111.222.333-96 | 23/11/1978 | Roberto | Dois vencidos, usado no caso do terceiro |
| 222.333.444-05 | 30/06/1992 | Carla | Carro em aberto, moto paga |
| 333.444.555-08 | 17/01/1969 | Paulo | Dois veículos em aberto, ainda a vencer |
| 444.555.666-19 | 05/12/1988 | Helena | Em dia |
| 666.777.888-30 | 08/07/1975 | Sérgio | Mais de 90 dias de atraso |
| 777.888.999-41 | 21/04/1995 | Luciana | Cerca de 40 dias de atraso |
| 888.999.000-78 | 11/10/1982 | Antônio | Pagou ontem, sem compensação |
| 999.000.111-12 | 29/02/2000 | Beatriz | Dívida pequena demais para parcelar |

## Lentidão e falhas

Por padrão, `valor-atualizado` leva 3 s, as demais rotas 200 ms, 2% falham (500 ou 503) e 2% levam 10 s.
`GET` e `PUT /_simulador` leem e mudam esses valores. `acordo_grava_sem_responder` grava o acordo e derruba a conexão.
`POST /_simulador/reiniciar` recria os dados. `GET /_simulador/associados` lista os associados fictícios para a tela de teste.

## Onde a documentação não diz, o que foi assumido

- `parcelas` do acordo não conta a entrada.
- A 2ª via traz o valor original, como na conversa D1, sem multa e juros.
- A 2ª via vence em 3 dias, ou na data original se ela for posterior.
- Os boletos continuam em aberto depois do acordo.
- O ERP não confere a política de parcelamento.
- A linha digitável usa o banco fictício 000 e não pode ser paga.
