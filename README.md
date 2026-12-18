# Universo Paralello #19 — Line-up Planner (PWA)

🌐 **App no ar (GitHub Pages):** https://joaovitor57.github.io/up19-lineup/

Aplicativo web estático, 100% offline-first e sem dependências externas (zero CDN) para montar seu roteiro nos 8 palcos do **Universo Paralello #19** (27/12/2026 a 04/01/2027, Praia de Pratigi — BA) e gerar um card PNG personalizado pronto para WhatsApp e Instagram Stories.

## Estrutura do Projeto

```text
up19-lineup-app/
├── index.html                    # Página principal + Meta Tags Open Graph + PWA
├── manifest.json                 # Configuração de aplicativo instalável (PWA)
├── sw.js                         # Service Worker para uso 100% offline em Pratigi
├── .nojekyll                     # Desativa Jekyll para deploy rápido no GitHub Pages
├── css/
│   └── styles.css                # CSS 100% local (Modo Noite OLED + Sol na Praia)
├── js/
│   ├── state.js                  # Estado versionado (localStorage up19_state_v2)
│   ├── share-card.js             # Gerador de Card PNG (4:5, 9:16 e Automático) + @handle
│   └── app.js                    # Controlador principal, busca sem acento e fallback in-app
├── data/
│   ├── lineup.json               # Fonte única de dados (8 palcos + estrutura pronta p/ Timetable)
│   └── local-preview-fallback.js # Fallback para abrir index.html direto do disco (file://)
└── assets/
    ├── og-cover.png              # Capa de compartilhamento 1200x630 (WhatsApp/Instagram)
    ├── icon-192.png              # Ícone PWA 192x192
    ├── icon-512.png              # Ícone PWA 512x512
    ├── apple-touch-icon.png      # Ícone iOS 180x180
    └── favicon.svg               # Favicon vetorial
```

## Como publicar no GitHub Pages

1. Envie todo o conteúdo desta pasta para a raiz da branch `main` do repositório [`joaovitor57/up19-lineup`](https://github.com/joaovitor57/up19-lineup).
2. No GitHub, abra **Settings → Pages**.
3. Em **Build and deployment → Source**, selecione **Deploy from a branch**, escolha **`main`** e pasta **`/ (root)`**, e clique em **Save**.
4. Em 1–2 minutos o app estará no ar em **https://joaovitor57.github.io/up19-lineup/** — 100% livre de selos externos e pronto para uso offline (PWA).

## Como atualizar quando sair o Timetable oficial (Fase 3)

Abra `data/lineup.json` e preencha os campos `day`, `startTime` e `endTime` de cada artista:

```json
{
  "id": "main-floor::alok",
  "name": "Alok",
  "day": "31/12",
  "startTime": "23:30",
  "endTime": "01:00",
  "tags": ["Mainstage"]
}
```

Assim que esses campos forem preenchidos, o app exibirá automaticamente o selo de dia e horário nos cards de cada artista e no card PNG compartilhado.

> Ao publicar atualizações importantes, incremente a constante `CACHE_VERSION` na linha 6 do arquivo `sw.js` (ex.: `up19-cache-v1.0.1`) para renovar o cache offline dos usuários.

## Novidades da v1.1.0 (Roteiro Dinâmico)
- **Seleção dos dias (27/12 a 04/01):** cada pessoa ativa apenas os dias em que estará em Pratigi.
- **Zero roteiro fixo:** cada dia começa livre com botão **+ Bloco** (período, horário opcional, palco ou atividade de descanso/praia/alimentação/encontro e nota rápida).
- **Conexão com Minha Seleção:** vincule seus DJs favoritos direto dentro de cada bloco, com contador de quantos DJs marcados ainda estão sem dia definido.
- **Botão Limpar Roteiro** independente da seleção de artistas, com migração automática de dados salvos na versão anterior.

## Novidades da v1.2.0 (Aba Dedicada: Timeline por Palco)
- **Nova aba `🕒 Timeline`:** menu inferior otimizado para 5 botões no mobile e aba dedicada no desktop.
- **Ativação automática com o Timetable oficial:** basta preencher `day` (`"2026-12-31"` ou `"31/12"`), `startTime` (`"23:30"`) e `endTime` (`"01:00"`) no `data/lineup.json` para a linha do tempo cronológica de cada palco acender automaticamente.
- **Modo Prévia de Demonstração:** enquanto o timetable oficial não é liberado, o usuário pode testar o visual com horários fictícios (sem alterar seus dados reais).
- **Detector de conflito entre palcos:** destaca automaticamente quando dois DJs marcados na *Minha Seleção* se sobrepõem no mesmo horário em palcos diferentes.
- **Indicador "Tocando Agora" 100% offline:** usa o relógio do celular durante os dias do festival com barra de progresso em tempo real e botão para pular para o set atual.
- **Botão `+ Roteiro` em 1 toque:** envia o set diretamente para o dia, período e horário certos na aba *Roteiro*.

## Novidades da v1.3.0 (Possíveis Horários do Main Floor)
- **Main Floor com grade horária provisória (27/12 a 02/01):** 72 atrações preenchidas com dia, início e término, preservando 100% dos `id`s originais.
- **Intervalos e TBC na Timeline:** exibição visual dos blocos de `INTERVALO` (incluindo o intervalo pré-virada 31/12 18:00–22:00) e do slot `02/01 07:00–09:00 TBC`.
- **Viradas de meia-noite:** sets que cruzam 00:00 (*Victor Ruiz* 27/12→28/12 e *Ajja* 28/12→29/12) exibem selo *vira a noite* e cartão de continuação automático na madrugada seguinte.
- **Horários nos cards e no compartilhamento:** selos `DD/MM • HH:MM–HH:MM` nos cards das abas *Palcos* / *Seleção* e inclusão automática no card PNG e texto do WhatsApp.

## Novidades da v1.3.1 (Ordenação Cronológica no Card PNG, Seleção e Texto)
- **Ordenação por dia e horário:** atrações com data aparecem primeiro em ordem cronológica (`27/12` → `04/01` e por horário de início) com divisórias sutis entre dias.
- **Sem data no final em ordem alfabética:** atrações e palcos ainda sem data ficam automaticamente no final da lista em ordem A–Z.
- **Layout aprimorado para 1 palco:** quando apenas 1 palco é selecionado (mesmo com dezenas de atrações), o card agora ocupa toda a largura da imagem (com divisão automática em 2 colunas internas quando necessário), eliminando o espaço vazio lateral.

## Novidades da v1.3.2 (Layout, Responsividade e Carrossel Deslizável)
- **Escolha de palcos deslizável no Desktop e Mobile:** todas as barras de palcos, filtros e dias agora suportam arraste com o mouse (*drag-to-scroll*), rolagem horizontal com a rodinha do mouse, setas `‹` / `›` e degradê lateral automático quando há mais itens fora da tela.
- **Alternância rápida com `Todos (8)`:** clicar em um palco centraliza a pílula na barra; clicar novamente no palco já ativo retorna imediatamente para `Todos (8)`.
- **Alinhamento corrigido:** corrigido o `padding` do cabeçalho (`.header-inner`) que ficava 28px mais largo que o conteúdo principal, ampliado o container desktop (`1120px`), ajustado o badge da aba *Minha Seleção* e reformulada a legenda com chips de alto contraste incluindo `4× × Limpar`.

## Novidades da v1.4.0 (Roteiro Dinâmico Automático + Interface Simplificada)
- **Gerador de Roteiro Dinâmico (`✨ Gerar pela Seleção`):** cria blocos automaticamente a partir dos DJs selecionados, agrupa sequências contínuas no mesmo palco, desempata conflitos por prioridade (`★ > ✓ > ?`), insere pausas opcionais de descanso/praia e preserva blocos manuais.
- **Gaveta "Aguardando horário":** exibe no topo do Roteiro todos os DJs marcados em palcos ainda sem timetable (com opção de distribuí-los como sugestão pela vibe de cada palco).
- **Cards do topo clicáveis:** os 4 indicadores (*Marcados*, *★ Imperdível*, *✓ Quero ver*, *? Se der*) agora funcionam direto como filtros instantâneos, removendo a barra duplicada de filtros.
- **Palcos recolhíveis (sanfona) + Ordenação `A–Z | 🕒 Horário`:** toque no cabeçalho de qualquer palco para recolher/expandir ou use *Recolher todos* para navegar rápido entre os 8 palcos.
- **Card PNG do Roteiro por Dia (Papel de Parede):** no modal de compartilhamento, alterne entre **Por Palco** e **Roteiro por Dia** (semana toda ou dia único `9:16` pronto para a tela de bloqueio).

## Novidades da v1.5.0 (Exportação: 1 Arquivo PNG por Dia)
- **Modo padrão `📅 1 Arquivo por Dia`:** gera automaticamente um arquivo PNG separado e nomeado para cada dia que tiver DJs marcados ou blocos no Roteiro (ex.: `up19-27-12-dom.png`, `up19-28-12-seg.png`...), além de um card extra `up19-sem-data.png` para atrações de palcos ainda sem horário.
- **Envio e download em lote:** botões para **Enviar Todos** de uma vez via Web Share (WhatsApp / Galeria / Stories no celular), **Baixar Todos (1 por dia)** sequencialmente ou salvar/enviar apenas o dia selecionado na prévia.
- **Navegação por dia na prévia:** carrossel de dias + botões `‹ Anterior` / `Próximo ›` exibindo o nome do arquivo antes de baixar, mantendo também a opção **`🎛️ Tudo em 1 Card`** para resumo geral.

## Novidades da v1.5.1 (Novas Datas Confirmadas + Suporte a Data sem Horário)
- **Palco Paralello (5 dias confirmados):** datas de **28, 29 e 30/12, 01 e 03/01** aplicadas a 25 atrações já cadastradas + inclusão de **Selecta Vitrola** e **Wicked Digital Sounds** (28/12).
- **UP Beach Club:** **Jula** confirmada em `30/12 às 06:30` e **Marcello Paulista** confirmado em `30/12` (além do horário de funcionamento atualizado: *06h às 18h*).
- **Chill Out:** **Ota Blind** confirmado em `29/12` (horário do palco atualizado: *a partir das 22h*).
- **Suporte completo a "data confirmada com horário a definir":** artistas que já têm dia confirmado aparecem na **Timeline** (com selo `📅 Horário a definir`), são alocados automaticamente no dia certo pelo **Gerador de Roteiro**, entram ordenados no filtro **`🕒 Horário`** da aba *Palcos* e saem no card PNG do respectivo dia.

## Novidades da v1.5.2 (Exportação Simplificada + Rodapé com Versão)
- **Modal de Card PNG mais direto:** removida a seleção manual de proporção (*Feed 4:5* / *Stories 9:16*, mantendo sempre o tamanho padrão automático), removidos os botões de **Copiar Texto** e **Compartilhar/Enviar**, deixando apenas o fluxo limpo de **Baixar PNG** (em lote por dia ou individual).
- **Rodapé com versão do site:** adicionado rodapé discreto ao final do app exibindo a versão ativa (`v1.5.2`) para facilitar conferir se o cache offline/Netlify já atualizou.

## Novidades da v1.5.3 (18 Novas Datas Aplicadas — Somente Datas, Sem Horários)
- **Artboat (+10 datas):** Zac (`28/12`), Unfazed e No One Knows (`29/12`), Curol e D-Nox (`30/12`), Deer Jade, Viot, Maz e Juan Hansen (`02/01`) e Olivier Weiter (`03/01`).
- **UP Beach Club (+5 datas):** Etta (`29/12`), Breaking Beattz (`30/12`), Meca e Zaro (`02/01`) e Aline Rocha (`03/01`).
- **303 Stage (+2 datas):** Marian Flow e Ekanta vs Swarup (`03/01`).
- **Tropikalien (+1 data):** Secular Bonzo (`27/12`).
- Todas as 18 novas entradas foram aplicadas **apenas com a data confirmada (horário a definir)** para evitar distorções de fuso horário, levando o catálogo para **120 atrações com data em 7 palcos**.

## Novidades da v1.5.4 (+6 Novas Datas Aplicadas e Limpeza de Duplicata)
- **Palco Paralello (+1 data + separação de cadastro):** **Primeira Pedra** separada de *Doentes do Amor* e confirmada em `29/12` (horário a definir); *Doentes do Amor* mantida como entrada própria sem data.
- **Artboat (+3 datas):** **Kamilo Sanclemente** (`29/12`), **Facundo Mohrr** (`29/12`) e **Sone.** (`30/12`), todos sem horário definido.
- **UP Beach Club (+2 datas):** **Duvyx** (`27/12`) e **Evokings** (`01/01`), sem horário definido.
- **Chill Out (limpeza):** removida a duplicata de **Lunaumbra** (confirmada no palco *Tropikalien* pelo showcase da Padang Records).
- Catálogo atualizado para **126 atrações com data em 7 palcos** (536 atrações no total).

## Novidades da v1.5.5 (Migração para GitHub Pages)
- **URL oficial atualizada:** todas as meta tags Open Graph/Twitter (`index.html`), rodapés dos cards PNG (`js/share-card.js`) e links do app agora apontam para **`https://joaovitor57.github.io/up19-lineup/`**.
- **Estrutura otimizada para GitHub Pages:** removido `netlify.toml` e incluído arquivo `.nojekyll` na raiz para publicação mais rápida e limpa, sem sobreposição de selos na barra inferior mobile.
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.5`.

## Novidades da v1.5.6 (2º Set do Blazy no B2B + Padronização Sem Horário)
- **UP Beach Club (+1 data):** **Victor Lou b2b Blazy** atualizado com data `02/01` (2º set do Blazy verificado no Bandsintown/Hypebot, sem horário definido).
- **Main Floor (mantido conforme flyer oficial):** **GR-87 b2b Cosmic Species** preservado em `02/01 • 00:00–02:00`.
- **Padronização fora do Main Floor:** removido o horário isolado da **Jula** (`30/12`), deixando todas as 55 datas fora do Main Floor no padrão uniforme *"somente data / horário a definir"* até a divulgação da timetable oficial.
- Catálogo atualizado para **127 atrações com data em 7 palcos** (536 atrações no total) e cache offline atualizado para `up19-cache-v1.5.6`.

## Novidades da v1.5.7 (Cards PNG por Dia: Leitura e Identificação por Palco Aprimoradas)
- **Ordem cronológica com coluna de horário fixa:** todos os nomes de artistas com horário agora ficam alinhados na mesma linha vertical, sem efeito zigue-zague.
- **Selos de palco coloridos:** pílulas de palco preenchidas com a cor oficial de cada pista + ponto colorido + barra lateral de 10px, além de **resumo visual de palcos** no cabeçalho de cada dia (ex.: `Main Floor (6) • Artboat (2) • Beach Club (1)`).
- **Seção `⏳ HORÁRIO A DEFINIR • POR PALCO`:** artistas com data confirmada e horário a definir são agrupados automaticamente em cartões coloridos por palco abaixo da programação cronológica (sem repetir `"A definir"` em todas as linhas).
- **Quebra em até 2 linhas e destaque para `★ Imperdível`:** nomes longos (como *Sintonia 25 Anos*) não são cortados; itens `★ Imperdível` ganham fundo dourado sutil; dias com poucos itens usam fontes maiores para melhor leitura no celular.
- **Legenda no Card `Sem data`:** incluída a legenda `★ Imperdível • ✓ Quero ver • ? Se der` e cabeçalhos coloridos por palco também no card de *Aguardando Horários (A–Z)*.

## Novidades da v1.5.8 (Rodapé Centralizado e Livre do Botão Voltar ao Topo)
- **Rodapé simplificado e centralizado:** atualizado para **`UP Planner Ed. 19 - V: 1.5.8`** centralizado horizontalmente com respiro lateral (`52px`), evitando que o botão flutuante `↑` (*Voltar ao topo*) cubra o número da versão no mobile.
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.8`.

## Novidades da v1.5.9 (Correção para Salvar Imagens no iOS via Web Share + Blob)
- **Prévia com `Blob` e `URL.createObjectURL`:** substituiu strings `base64` gigantes na prévia do modal por `Blob` leve (`canvas.toBlob`), reduzindo uso de memória e destravando o *"Salvar em Fotos"* no toque longo do iOS Safari.
- **Web Share API nativa no iPhone/iPad:** os botões **📲 Salvar PNG** e **📲 Salvar Todos** agora abrem o menu nativo do iOS (`navigator.share({ files })`), permitindo salvar 1 ou todos os dias direto no app **Fotos** em um único toque (mantendo o download direto por `Blob URL` no Desktop e Android).
- **Prévia mais compacta no modal (`40dvh`):** mantém o botão de salvar visível na tela do iPhone sem precisar rolar o painel.
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.9`.

## Novidades da v1.5.10 (Minha Seleção com Sanfona por Palco e Filtro Superior Direto)
- **Palcos recolhíveis na aba Minha Seleção:** toque no cabeçalho de qualquer palco para expandir/recolher os artistas selecionados, com botão compacto **Recolher todos / Expandir todos** quando houver mais de um palco.
- **Filtro superior ativo na Minha Seleção:** os cards do topo (`Marcados`, `★ Imperdível`, `✓ Quero ver`, `? Se der`) agora filtram diretamente a aba **Minha Seleção** sem redirecionar para a aba *Palcos*, exibindo chip de filtro ativo para limpeza em 1 toque.
- **Barra superior mais limpa:** rótulos dos botões simplificados (`🗑️ Limpar` e `🖼️ Card PNG`) e cache offline atualizado para `up19-cache-v1.5.10`.

## Novidades da v1.5.11 (Escolha do Formato de Exportação: Todos, Por Dia, Por Palco ou Por Prioridade)
- **4 modos de exportação no modal de PNG:** escolha entre **📄 Todos em 1 Arquivo**, **📅 Por Dia** (1 PNG por dia + card *Sem data*), **🎛️ Por Palco** (1 PNG por palco selecionado) ou **⭐ Por Prioridade** (*★ Imperdível*, *✓ Quero ver*, *? Se der*).
- **Navegação e download por modo:** carrossel de itens, botões *Anterior / Próximo* e exportação individual ou em lote com nomes de arquivo descritivos (`up19-palco-...png`, `up19-imperdiveis.png`, `up19-27-12-dom.png`, `up19-lineup-completo.png`).
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.11`.

## Novidades da v1.5.12 (Prévia Oficial Aplicada até 29/12)
- **Atualização de horários até 29/12:** aplicada a leitura das capturas da prévia oficial para **27/12** (*Main Floor*, *303 Stage*, *Chill Out*, *UP Beach Club*), **28/12** (todos os 7 palcos musicais) e **29/12** (*Main Floor*, *303 Stage*, *Palco Paralello*, *Chill Out*, *Tropikalien*, *Artboat*, *UP Beach Club*).
- **Novos nomes e ajustes:** adicionados *Higher1*, *T Cardoso*, *Ozmar*, *Blazy b2b Phaxe* e *Alok* no *Artboat* (29/12); grafias alinhadas (*Future Frequency*, *Wicked Digital*, *E.D.E.R*, *Adnan Sharif*); *Marcello Paulista* movido para `29/12` e *Victor Lou b2b Blazy* para `28/12` conforme as fotos.
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.12`.

## Novidades da v1.5.13 (Grade Completa 27/12 a 03/01 Aplicada via texto.txt)
- **Timetable completo aplicado:** 459 slots de `27/12` a `03/01` importados para *Main Floor*, *303 Stage*, *Palco Paralello*, *Chill Out*, *Tropikalien*, *Artboat* e *UP Beach Club*, com horários de término calculados pelo próximo set da pista.
- **Normalização de nomes e fallback offline:** grafias unificadas e `data/local-preview-fallback.js` sincronizado com `data/lineup.json`.
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.13`.

## Novidades da v1.5.14 (Merge Oficial texto.txt + Preservação de Itens Fora do Vazamento)
- **Base oficial aplicada:** 459 slots de `texto.txt` sincronizados nos 7 palcos musicais, com preservação explícita dos artistas que não constam no arquivo oficial (marcados com tag `vazado/catalogo`).
- **Cache offline atualizado (`sw.js`):** versão elevada para `up19-cache-v1.5.14`.

## Novidades da v1.5.15 (Correção Completa de `LINEUP.txt` — 02/01, Sets Repetidos, Términos e Deduplicação)
- **Dia `02/01 Sáb` restaurado (`2027-01-02`):** corrigidos os 61 sets de sábado que estavam agrupados por engano em `01/01` (`2027-01-01`).
- **Atrações repetidas no mesmo palco preservadas:** restaurados os 2ºs sets de **Swarup** (*Main Floor* `27/12 13:00` e `02/01 21:00`), **Fernanda Pistelli** (*Main Floor* `31/12 14:30` e `22:00`) e **Catan Cotie** (*Chill Out* `02/01 03:00` e `03/01 06:30`), além de correção na aba *Minha Seleção* para exibir cada horário pelo `id` único.
- **Términos (`endTime`) e intervalos ajustados:** términos automáticos calculados apenas entre sets contínuos (`<= 150 min`, incluindo viradas de meia-noite), removendo durações irreais de 4h–19h em fechamentos de pista/intervalos e atualizando `scheduleExtras` do *Main Floor*.
- **Deduplicação e fallback sincronizado:** unificadas grafias duplicadas (*Future Frequency*, *E.D.E.R*, *Adnan Sharif*, *Wicked Digital*, *Shoplift (v.o.r.)*, *Letricia Live*) com migração automática de IDs salvos no `localStorage`, sincronização de `data/local-preview-fallback.js` e cache offline `up19-cache-v1.5.15`.
