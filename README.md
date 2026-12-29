# Minha Cidade

Jogo educativo de explorar o Recife (desktop). Three.js (WebGL2) + Vite. Cidade e texturas procedurais; efeitos sonoros são gravações CC0; o corpo do herói é um modelo CC0 (Quaternius, Universal Animation Library) em `public/models/`, com o traje pintado por shader.

**Instalar:** Node 22+ e `npm install`.
**Rodar:** `iniciar.bat` (build + servidor local + Edge em tela cheia). Dev: `npm run dev`.
Em notebook com GPU dedicada: Configurações do Windows > Gráficos > msedge.exe > Alto desempenho.

## Personagens
<!-- [2026-12-29] Criado: elenco jogável — Rafael Brito -->
Escolha por jogador no menu (`src/characters.js`).

| Personagem | Como se move |
|---|---|
| **Trama** | teia, balanço, web-zip e escalada |
| **Coandu** (porco-espinho) | corre a 32 m/s; **E**/RT (J2 **K**) rola por centenas de metros e ricocheteia; sem teia |
| **Sagui** | pulo duplo, escala 2× mais rápido, cipó |

## Controles
| Ação | J1 (teclado/mouse) | J2 (teclado) | Controle |
|---|---|---|---|
| Mover | WASD | setas | stick esquerdo |
| Balançar (segurar) | E / mouse esq. | K | RT ou RB |
| Web-zip | Q / mouse dir. | L | LT ou B |
| Pular | Espaço | J | A |
| Correr / puxar corda | Shift esq. | Shift dir. | LB |
| Mergulho | Ctrl ou C | I | X |
| Câmera | mouse | U / O | stick direito |
| Reposicionar | R | P | Select |
| Escalar ⇄ correr na parede | V | H | Y |
| Ler a placa próxima | T / clique | Enter | B ou R3 |
| Mapa (roda: zoom · arraste · clique: viajar) | M | | stick e gatilhos (com o mapa aberto) |

**Na parede:** começa em modo escalada (parado ou em qualquer direção; Shift acelera, Ctrl solta, Espaço salta).

Esc ou Start pausa · F tela cheia. Menus: direcional + A.

**2 jogadores:** com 2 controles, um para cada; com 1, o J1 fica no teclado/mouse e o J2 no controle; sem controle,
os dois no teclado (alguns teclados não registram muitas teclas ao mesmo tempo). Juntos, a câmera é única; a mais
de 30 m, ou sem linha de visão, a tela divide. Cores do traje são escolhidas no menu.

## Jogo educativo
<!-- [2026-12-29] Criado: placas, leitura, contas, missões e praças — Rafael Brito -->
- **Missões:** ir até pontos turísticos; chegar vale 1000 pontos e abre a placa do lugar.
- **Perigos:** em vez de lutar, resolve-se lendo um texto curto ou fazendo uma conta (nível no menu: Fácil, Médio, Difícil).
  Errar não tira ponto. Com 2 jogadores, a pergunta só aparece quando os dois confirmam a leitura.
- **Shoppings:** <!-- [2026-12-29] Criado --> contorno real, fachada própria, entradas, letreiro, claraboias, edifícios-garagem
  em que se pode subir e pátios com carros. Cores, bloco elevado e claraboias são suposições (`tools/recife_urban.py`).
- **Cercas e muros:** só os mapeados no OpenStreetMap; os meio-fios das praças são apenas visuais.
- **Placas:** pontos turísticos, praças, parques, shoppings, estádios e avenidas; o nome do lugar aparece na tela.
- **Praças e parques:** grama 3D, mata, canteiros, quadras, parquinhos, bancos, fontes, monumentos e coretos, nas posições
  do OpenStreetMap. O que não está mapeado não aparece, e a aparência das peças é genérica.
- Textos e perguntas: `src/edu/content.js` (pedem revisão pedagógica e de fatos).

## Mapas
<!-- [2026-12-29] Alterado: Recife inteiro em blocos; escalada por apoios; natação, tubarões e cães — Rafael Brito -->
**Recife inteiro** (≈135 mil prédios), carregado em blocos de 500 m ao redor dos jogadores. Os botões do menu são pontos
de partida (Marco Zero, Boa Viagem, Casa Forte, Várzea · `?mapa=centro|boaviagem|casaforte|varzea`); **M** abre o mapa
para viajar. **Cidade do futuro:** `?mapa=neo`.

**Pontes:** <!-- [2026-12-29] Criado — Rafael Brito --> as pontes sobre água são 3D e elevadas, com rampas, arcos e
pilares; dá para atravessar e nadar por baixo. Maurício de Nassau (estátuas) e Boa Vista (treliça de ferro) têm desenho
próprio. Viadutos sobre terra continuam no nível da rua.

**Estádios:** <!-- [2026-12-29] Criado — Rafael Brito --> Arruda, Ilha do Retiro e Aflitos em 3D sobre o contorno do
OpenStreetMap. O que foi suposto (alturas, cores, torres da Ilha e dos Aflitos, lado sem anel superior no Arruda) está
descrito no topo de `src/recife/stadiums.js`. A Arena Pernambuco fica fora do Recife e não está no mapa.

**Na água:** WASD nada, Shift acelera, Ctrl mergulha, Espaço salta; a teia funciona de dentro d'água. No mar há
tubarões-cabeça-chata e tubarões-tigre.

Dados © colaboradores do OpenStreetMap (ODbL). Regenerar: `python tools/recife_city.py <pasta_dos_brutos>`
(baixa o que faltar; requer Pillow, numpy, scipy e shapely) → `public/recife/city/`.

**Pendente (segunda etapa): relevo.** O chão é plano; o roteiro está no `TODO [ESTIGMERGIA]` de `tools/recife_city.py`.

## Arquitetura (src/)
- `recife/`: `world.js` carga/descarga de blocos e roteiro · `tile.worker.js` + `paint.js` preparo do bloco fora da thread principal · `buildings.js` contornos reais + fachadas · `ground.js` chão, água, cais, pontes · `landmarks.js` cartões-postais · `life.js` árvores, carros, barcos · `fauna.js` tubarões e cães · `map.js` mapa e viagem · `roads.js` ruas, faixas e calçadas · `grass.js` + `parks.js` grama e mobiliário · `urban.js` shoppings, cercas e estacionamentos · `bridges.js` pontes elevadas (dados: `tools/recife_bridges.py`)
- `edu/`: `content.js` textos · `signs.js` placas · `reader.js` leitura em dupla · `game.js` missões e perigos
- `climb.js` escalada com apoios fixos (IK)
- `collision.js` grade espacial + raycast DDA + esfera contra caixas de cantos arredondados · `city.js` layout da cidade · `towers.js` torres de cantos arredondados + fachadas neon (mesma forma da colisão) · `props.js` árvores, luminárias, halos e hologramas
- `player.js` física (pêndulo inextensível, wall-run, zip) · `aim.js` seleção de âncora (mira + assistência)
- `characters.js` elenco · `critters.js` coandu e sagui · `character.js` rig do herói · `anim.js` animação (molas + poses) · `skin.js` modelo com pele, clipes e retarget · `suit.js` traje original (texturas, visor) · `web.js` teias · `camera.js` spring-arm/FOV/shake · `input.js` teclado/mouse/controle por jogador · `lobby.js` jogadores, cores, menu por controle
- `fx.js` bloom/blur radial/aberração/ACES · `sky.js` céu + IBL · `audio.js` gravações CC0 (public/sfx) + trilha gerativa
- `main.js` loop (passo fixo 120 Hz), HUD, modos (missões / livre / corrida de anéis), resolução dinâmica
