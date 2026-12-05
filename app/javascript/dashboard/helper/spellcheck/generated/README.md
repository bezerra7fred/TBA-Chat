# Dicionário do corretor pt-BR

Artefatos gerados fora do runtime. O navegador só baixa, descomprime e usa;
nada sai da origem e nenhum texto do usuário é enviado.

## Arquivos

| Arquivo | Conteúdo | Cru | gzip |
|---|---|---|---|
| `known.txt.gz` | 256.336 radicais VERO (palavras válidas) | 2.835.091 B | 870.583 B |
| `suggestions.txt.gz` | 10.447 sugestões: radicais com frequência >= 200 + formas sem acento da lista compacta | 88.637 B | 41.024 B |

Total: 2.923.728 B crus, 911.607 B em gzip.

## Fontes e licenças

- Radicais: VERO 3.2, LGPLv3/MPL. Ver `LICENSE-vero.txt`.
- Frequência: FrequencyWords pt_BR (lista completa), MIT. Ver `LICENSE-frequency-words.txt`.

## Regenerar

```sh
node bin/generate-spellcheck.mjs <pt_BR.dic> <pt_br_full.txt>
```

O script normaliza para minúsculas, remove duplicatas, aceita só radicais
válidos com frequência >= 200 (até 20.000) e acrescenta as formas sem acento
da lista compacta. Grava os dois `.txt.gz` nesta pasta.

## Política de sugestão

Só corrige quando a palavra não está na lista de válidas, a diferença é uma
letra faltando, sobrando ou trocada de posição, e existe **exatamente uma**
candidata. Uma letra errada (substituição) não é corrigida automaticamente
porque pode apontar para outra palavra válida.

As formas sem acento entram de propósito: o compositor encadeia o resultado
do dicionário pela lista de acentos, então `vocee` vira `voce` e depois
`você`, na mesma transação de histórico.

## Por que não expandir todos os afixos

`unmunch` do Hunspell chegou a 83.189.912 linhas (1,47 GB) antes de ser
interrompido: grande demais para baixar e manter na memória do navegador.
Os radicais cobrem as formas válidas; a lista frequente dá as sugestões.
