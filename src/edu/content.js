// [2026-12-29] Criado: todo o texto educativo do jogo (placas, perguntas, perigos e contas) — Rafael Brito
// Público: crianças lendo (e jogando em dupla). Frases curtas, uma ideia por frase.
// TODO [ESTIGMERGIA]: revisão pedagógica e de fatos por professor(a)
// - Os textos foram conferidos em buscas na web em 2026-12-29 (imprensa local, Wikipédia, guias), não em fonte oficial.
// - Para acrescentar lugares ou perguntas, basta editar este arquivo: nada mais precisa mudar.

/** Pontos turísticos: placa grande, missão e pergunta. */
export const LANDMARKS = [
  { id: 'marcozero', name: 'Marco Zero', lat: -8.06315, lon: -34.87135,
    text: ['A Praça do Marco Zero fica no Recife Antigo.', 'É daqui que se medem as distâncias das estradas de Pernambuco.', 'No chão há uma grande rosa dos ventos, do artista Cícero Dias.'],
    q: { p: 'Quem fez a rosa dos ventos do chão?', opts: ['Cícero Dias', 'Chico Science', 'Maurício de Nassau'], a: 0 } },
  { id: 'esculturas', name: 'Parque das Esculturas', lat: -8.06400, lon: -34.86940,
    text: ['Ele fica sobre os arrecifes, em frente ao Marco Zero.', 'As esculturas são do artista Francisco Brennand.', 'É um museu a céu aberto, e dá para chegar de barco.'],
    q: { p: 'O Parque das Esculturas é um museu...', opts: ['debaixo da terra', 'a céu aberto', 'dentro de um shopping'], a: 1 } },
  { id: 'sinagoga', name: 'Rua do Bom Jesus', lat: -8.06185, lon: -34.87135,
    text: ['Nesta rua fica a sinagoga Kahal Zur Israel.', 'Ela é considerada a primeira sinagoga das Américas.', 'Funcionou no tempo em que os holandeses governavam o Recife.'],
    q: { p: 'Quem governava o Recife quando a sinagoga funcionava?', opts: ['Os franceses', 'Os holandeses', 'Os italianos'], a: 1 } },
  { id: 'malakoff', name: 'Torre Malakoff', lat: -8.06100, lon: -34.87095,
    text: ['A torre foi construída no século 19.', 'Ela era um observatório, para olhar o céu.', 'Também era a entrada do Arsenal de Marinha. Hoje é um espaço cultural.'],
    q: { p: 'Para que servia um observatório?', opts: ['Para olhar o céu', 'Para guardar peixes', 'Para vender frutas'], a: 0 } },
  { id: 'nassau', name: 'Ponte Maurício de Nassau', lat: -8.06407, lon: -34.87614,
    text: ['No tempo dos holandeses, Maurício de Nassau mandou fazer uma ponte aqui.', 'Na inauguração, ele prometeu que um boi ia voar.', 'O "boi" era de pano, puxado por cordas!'],
    q: { p: 'Como o boi "voou"?', opts: ['Com asas de verdade', 'Puxado por cordas', 'De avião'], a: 1 } },
  { id: 'santaisabel', name: 'Teatro de Santa Isabel', lat: -8.06095, lon: -34.87850,
    text: ['O teatro foi inaugurado em 1850.', 'O nome é uma homenagem à Princesa Isabel.', 'Nele há peças, música e dança.'],
    q: { p: 'Em que ano o teatro foi inaugurado?', opts: ['1500', '1850', '2000'], a: 1 } },
  { id: 'palacio', name: 'Palácio do Campo das Princesas', lat: -8.06125, lon: -34.87715,
    text: ['Este palácio é a sede do Governo de Pernambuco.', 'É aqui que trabalha quem governa o estado.'],
    q: { p: 'Quem trabalha no palácio?', opts: ['O Governo do estado', 'Os pescadores', 'Os jogadores de futebol'], a: 0 } },
  { id: 'aurora', name: 'Rua da Aurora', lat: -8.05860, lon: -34.87905,
    text: ['A rua fica na beira do rio Capibaribe.', 'O caranguejo gigante lembra o Manguebeat.', 'O Manguebeat é um movimento de música do Recife, de Chico Science e outros artistas.'],
    q: { p: 'Que bicho lembra o Manguebeat?', opts: ['O caranguejo', 'O pinguim', 'O camelo'], a: 0 } },
  { id: 'saopedro', name: 'Pátio de São Pedro', lat: -8.06700, lon: -34.87935,
    text: ['O pátio fica em frente à igreja de São Pedro dos Clérigos.', 'Em volta há casas coloridas.', 'É um lugar de festas e de frevo.'],
    q: { p: 'Que dança se vê nas festas do pátio?', opts: ['Frevo', 'Balé no gelo', 'Sapateado russo'], a: 0 } },
  { id: 'mercado', name: 'Mercado de São José', lat: -8.06875, lon: -34.87775,
    text: ['O mercado foi inaugurado em 1875.', 'Sua estrutura é de ferro.', 'Lá se vende artesanato, comida e peixe.'],
    q: { p: 'De que é feita a estrutura do mercado?', opts: ['De gelo', 'De ferro', 'De papel'], a: 1 } },
  { id: 'cincopontas', name: 'Forte das Cinco Pontas', lat: -8.07135, lon: -34.88060,
    text: ['Os holandeses construíram este forte em 1630.', 'No começo ele tinha cinco pontas. Depois ficou com quatro!', 'Hoje abriga o Museu da Cidade do Recife.'],
    q: { p: 'Quantas pontas o forte tem hoje?', opts: ['Quatro', 'Cinco', 'Dez'], a: 0 } },
  { id: 'casacultura', name: 'Casa da Cultura', lat: -8.06580, lon: -34.88290,
    text: ['Este prédio já foi uma prisão, a Casa de Detenção.', 'Hoje as antigas celas são lojas de artesanato.'],
    q: { p: 'O que há hoje nas antigas celas?', opts: ['Lojas de artesanato', 'Presos', 'Tubarões'], a: 0 } },
  { id: 'brum', name: 'Forte do Brum', lat: -8.05460, lon: -34.87200,
    text: ['O forte protegia a entrada do porto.', 'Hoje é um museu militar.'],
    q: { p: 'O que o forte protegia?', opts: ['A entrada do porto', 'Uma fábrica de doces', 'Um estádio'], a: 0 } },
  { id: 'casaforte', name: 'Praça de Casa Forte', lat: -8.03420, lon: -34.91890,
    text: ['O paisagista Burle Marx desenhou esta praça nos anos 1930.', 'Ela tem jardins e lagos com plantas da água.'],
    q: { p: 'O que faz um paisagista?', opts: ['Desenha jardins', 'Conserta carros', 'Pilota barcos'], a: 0 } },
  { id: 'jaqueira', name: 'Parque da Jaqueira', lat: -8.03700, lon: -34.90500,
    text: ['O parque é um grande espaço verde.', 'Tem árvores, brinquedos e pista para caminhar e pedalar.'],
    q: { p: 'O que se pode fazer no parque?', opts: ['Caminhar e pedalar', 'Esquiar na neve', 'Pescar tubarão'], a: 0 } },
  { id: 'boaviagem', name: 'Praia de Boa Viagem', lat: -8.11800, lon: -34.89500,
    text: ['Os arrecifes são paredões naturais perto da praia. O nome Recife vem deles.', 'Na maré baixa aparecem piscinas naturais.', 'ATENÇÃO: há risco de tubarão. Leia as placas e não entre no mar aberto.'],
    q: { p: 'Onde é mais seguro tomar banho?', opts: ['No mar aberto, lá no fundo', 'Onde os arrecifes protegem, seguindo as placas', 'Onde a placa diz "perigo"'], a: 1 } },
];

/** Placas de identificação: texto por tipo de lugar. */
export const KINDS = {
  praca: { icon: '🌳', label: 'Praça', text: ['Praça é um lugar de encontro ao ar livre.', 'Cuide dos bancos e das plantas. Lixo é na lixeira.'] },
  parque: { icon: '🌲', label: 'Parque', text: ['Parque é uma área verde para brincar e caminhar.', 'As árvores dão sombra e limpam o ar.'] },
  shopping: { icon: '🛍️', label: 'Shopping', text: ['Shopping é um centro com muitas lojas juntas.', 'Antes de comprar, compare os preços!'] },
  estadio: { icon: '⚽', label: 'Estádio de futebol', text: ['Estádio é onde acontecem os jogos.', 'Torça com alegria e respeite a torcida do outro time.'] },
  avenida: { icon: '🛣️', label: 'Avenida', text: ['Avenida é uma rua larga, com muito movimento.', 'Atravesse na faixa e olhe para os dois lados.'] },
};
export const STADIUMS = {
  'Estádio José do Rego Maciel': 'É o Arruda, a casa do Santa Cruz.',
  'Estádio Eládio de Barros Carvalho': 'É o estádio dos Aflitos, a casa do Náutico.',
  'Estádio Adelmar da Costa Carvalho': 'É a Ilha do Retiro, a casa do Sport.',
};

/** Perigos resolvidos com LEITURA. */
const READING = [
  { title: 'Rua alagada', story: 'Choveu muito. A placa diz: "Rua da frente alagada. Use a ponte da direita."', q: 'Por onde as pessoas devem passar?', opts: ['Pela rua alagada', 'Pela ponte da direita', 'Pelo meio do rio'], a: 1 },
  { title: 'Gato no telhado', story: 'Dona Lia escreveu: "Meu gato Frevo é amarelo. Ele subiu no telhado e usa uma coleira azul."', q: 'Qual gato você deve salvar?', opts: ['O preto de coleira vermelha', 'O amarelo de coleira azul', 'O branco sem coleira'], a: 1 },
  { title: 'Caixa perigosa', story: 'No rótulo está escrito: "Produto tóxico. Não abra. Chame os bombeiros pelo número 193."', q: 'O que o herói deve fazer?', opts: ['Abrir para ver', 'Ligar 193', 'Jogar no rio'], a: 1 },
  { title: 'Criança perdida', story: 'O bilhete diz: "Meu nome é Davi. Minha mãe está na praça, perto do coreto."', q: 'Aonde você vai levar o Davi?', opts: ['Ao estádio', 'À praça, perto do coreto', 'Ao porto'], a: 1 },
  { title: 'Remédio da vovó', story: 'A receita diz: "Tomar 1 comprimido depois do almoço."', q: 'Quando a vovó deve tomar o remédio?', opts: ['Antes de dormir', 'Depois do almoço', 'Ao acordar'], a: 1 },
  { title: 'Fio caído', story: 'O aviso diz: "Fio elétrico caído. Não toque. Afaste as pessoas e chame socorro."', q: 'Qual é a atitude certa?', opts: ['Segurar o fio', 'Afastar as pessoas e chamar socorro', 'Pular por cima'], a: 1 },
  { title: 'Lixo no mangue', story: 'O cartaz diz: "O mangue é berçário de peixes e caranguejos. Lixo mata os filhotes."', q: 'Por que o mangue é importante?', opts: ['É onde nascem peixes e caranguejos', 'É um estacionamento', 'É onde se joga lixo'], a: 0 },
];

export const LEVELS = { facil: 'Fácil', medio: 'Médio', dificil: 'Difícil' };

const int = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
/** Alternativas erradas próximas da certa, sem repetir nem negativas. */
function choices(answer) {
  const set = new Set([answer]);
  while (set.size < 3) { const v = answer + int(-4, 4); if (v >= 0) set.add(v); }
  const opts = [...set].sort((a, b) => a - b);
  return { opts: opts.map(String), a: opts.indexOf(answer) };
}

/** Perigos resolvidos com CONTA; o nível define os números e as operações. */
function math(level) {
  const max = { facil: 5, medio: 20, dificil: 50 }[level];
  const a = int(2, max), b = int(1, max);
  const small = level === 'dificil' ? int(4, 9) : int(2, 5), each = int(2, level === 'dificil' ? 9 : 5);
  const list = [
    { title: 'Barco à deriva', story: `No barco há ${a} crianças e ${b} adultos. Cada pessoa precisa de 1 colete.`, q: `Quantos coletes você deve levar? (${a} + ${b})`, n: a + b },
    { title: 'Ponte em obra', story: `A ponte precisa de ${a + b} tábuas. Já colocaram ${a}.`, q: `Quantas tábuas faltam? (${a + b} − ${a})`, n: b },
    { title: 'Balões presos', story: `Havia ${a + b} balões na árvore. O vento levou ${b}.`, q: `Quantos balões você vai resgatar? (${a + b} − ${b})`, n: a },
  ];
  if (level !== 'facil') list.push(
    { title: 'Falta de água', story: `São ${small} famílias. Cada família precisa de ${each} garrafas de água.`, q: `Quantas garrafas ao todo? (${small} × ${each})`, n: small * each },
  );
  if (level === 'dificil') list.push(
    { title: 'Entrega de lanches', story: `Você tem ${small * each} lanches para dividir igualmente entre ${small} escolas.`, q: `Quantos lanches cada escola recebe? (${small * each} ÷ ${small})`, n: each },
  );
  const c = list[int(0, list.length - 1)];
  return { title: c.title, story: c.story, q: c.q, ...choices(c.n) };
}

let lastReading = -1;
/** Sorteia um perigo: metade leitura, metade conta. */
export function challenge(level) {
  if (Math.random() < 0.5) return math(level);
  let i = int(0, READING.length - 1);
  if (i === lastReading) i = (i + 1) % READING.length;
  lastReading = i;
  return READING[i];
}

export const SHARK_LESSON = {
  title: 'Tubarão!', story: 'No Recife, há risco de tubarão no mar aberto. Perigo maior: água turva, maré alta, mar fundo e banho sozinho. Siga as placas e os guarda-vidas.',
  q: 'O que fazer para se proteger?', opts: ['Nadar sozinho no fundo', 'Seguir as placas e os guarda-vidas', 'Entrar no mar de noite'], a: 1,
};
