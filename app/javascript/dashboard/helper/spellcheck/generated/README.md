# Dicionário do corretor pt-BR

Artefatos gerados fora do runtime. O navegador só baixa, descomprime e usa;
nada sai da origem e nenhum texto do usuário é enviado.

## Arquivos

| Arquivo | Conteúdo | Cru | gzip |
|---|---|---|---|
| `known.txt.gz` | 293.905 palavras válidas (256.336 radicais VERO + 48.998 formas frequentes, com sobreposição) | 3.160.133 B | 967.757 B |
| `suggestions.txt.gz` | 48.998 palavras frequentes, em ordem de frequência | 422.950 B | 193.561 B |

Total: 3.583.083 B crus, 1.161.318 B em gzip.

## Fontes e licenças

- Radicais: VERO 3.2, LGPLv3/MPL. Ver `LICENSE-vero.txt`.
- Frequência: FrequencyWords pt_BR 50k, MIT. Ver `LICENSE-frequency-words.txt`.

## Regenerar

```sh
node bin/generate-spellcheck.mjs <pt_BR.dic> <pt_br_50k.txt>
```

O script normaliza para minúsculas, remove duplicatas, descarta a forma sem
acento quando a acentuada também está na lista, limita a 50.000 sugestões e
grava os dois `.txt.gz` nesta pasta.

## Política de sugestão

Só corrige quando a palavra não está na lista de válidas, a diferença é uma
letra faltando, sobrando ou trocada de posição, e existe **exatamente uma**
candidata. Uma letra errada (substituição) não é corrigida automaticamente
porque pode apontar para outra palavra válida; acentos continuam na lista
compacta do corretor.

## Por que não expandir todos os afixos

`unmunch` do Hunspell chegou a 83.189.912 linhas (1,47 GB) antes de ser
interrompido: grande demais para baixar e manter na memória do navegador.
Os radicais cobrem as formas válidas; a lista frequente dá as sugestões.
