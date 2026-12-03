// i18n.js — all interface text in 9 languages. Every screen reads through
// t(key); switching language re-renders the current scene instantly.
export const LANGUAGES = ['en', 'zh-CN', 'zh-TW', 'ja', 'ko', 'es', 'fr', 'de', 'pt'];

const STRINGS = {
  en: {
    tagline: 'Chase the leader — every 0.1s of gap is a car length.',
    start: 'START RACE', difficulty: 'DIFFICULTY', rookie: 'Rookie', pro: 'Pro', legend: 'Legend',
    roster: 'RIVAL ROSTER', achievements: 'ACHIEVEMENTS', best: 'BEST',
    lap: 'LAP', pos: 'POS', gap: 'GAP', lead: 'LEAD', speed: 'SPEED', nitro: 'NITRO',
    paused: 'PAUSED', resume: 'Resume', restart: 'Restart', results: 'RACE RESULTS',
    raceAgain: 'RACE AGAIN', toTitle: 'TITLE', totalTime: 'TOTAL TIME', bestLap: 'BEST LAP',
    fastestLap: 'FASTEST LAP', youWere: 'You were {gap}s from 1st — one more race?',
    youWon: 'You won the Sunset GP!',
    tut1: 'Hold UP / W to accelerate', tut2: 'Brake early for corners — steer to the inside line',
    tut3: 'SPACE for nitro — hit the glowing pads to refill',
    go: 'GO!', pressEnter: 'Press ENTER to start', newBest: 'NEW BEST TIME!',
    unlocked: 'Achievement unlocked: {name}', finalLap: 'FINAL LAP', finished: 'FINISH',
    draft: 'SLIPSTREAM!', overtake: 'OVERTAKE!', driftBoost: 'DRIFT BOOST!', passed: 'PASSED', offTrack: 'OFF TRACK', contentLine: '1 circuit · 5 cars · 3 difficulties · 8 achievements · 9 languages',
    howTo: 'Arrows / WASD drive · SPACE nitro · P pause · M mute · R restart',
  },
  'zh-CN': {
    tagline: '追赶领跑者——0.1 秒的差距就是一个车身。',
    start: '开始比赛', difficulty: '难度', rookie: '新手', pro: '职业', legend: '传奇',
    roster: '对手阵容', achievements: '成就', best: '最佳',
    lap: '圈数', pos: '名次', gap: '差距', lead: '领先', speed: '速度', nitro: '氮气',
    paused: '已暂停', resume: '继续', restart: '重开', results: '比赛结果',
    raceAgain: '再跑一局', toTitle: '标题', totalTime: '总时间', bestLap: '最快单圈',
    fastestLap: '全场最快圈', youWere: '你距离第一名只差 {gap} 秒——再来一局？',
    youWon: '你赢得了落日大奖赛！',
    tut1: '按住 ↑ / W 加速', tut2: '入弯提前刹车——切内线过弯',
    tut3: '空格使用氮气——压过发光垫补充',
    go: '出发！', pressEnter: '按回车开始', newBest: '新纪录！',
    unlocked: '解锁成就：{name}', finalLap: '最后一圈', finished: '完赛',
    draft: '尾流加速！', overtake: '超车！', driftBoost: '漂移加速！', passed: '被超车', offTrack: '偏离赛道', contentLine: '1 条赛道 · 5 辆车 · 3 个难度 · 8 个成就 · 9 种语言',
    howTo: '方向键 / WASD 驾驶 · 空格氮气 · P 暂停 · M 静音 · R 重开',
  },
  'zh-TW': {
    tagline: '追趕領跑者——0.1 秒的差距就是一個車身。',
    start: '開始比賽', difficulty: '難度', rookie: '新手', pro: '職業', legend: '傳奇',
    roster: '對手陣容', achievements: '成就', best: '最佳',
    lap: '圈數', pos: '名次', gap: '差距', lead: '領先', speed: '速度', nitro: '氮氣',
    paused: '已暫停', resume: '繼續', restart: '重開', results: '比賽結果',
    raceAgain: '再跑一局', toTitle: '標題', totalTime: '總時間', bestLap: '最快單圈',
    fastestLap: '全場最快圈', youWere: '你距離第一名只差 {gap} 秒——再來一局？',
    youWon: '你贏得了落日大獎賽！',
    tut1: '按住 ↑ / W 加速', tut2: '入彎提前煞車——切內線過彎',
    tut3: '空白鍵使用氮氣——壓過發光墊補充',
    go: '出發！', pressEnter: '按 Enter 開始', newBest: '新紀錄！',
    unlocked: '解鎖成就：{name}', finalLap: '最後一圈', finished: '完賽',
    draft: '尾流加速！', overtake: '超車！', driftBoost: '漂移加速！', passed: '被超車', offTrack: '偏離賽道', contentLine: '1 條賽道 · 5 輛車 · 3 個難度 · 8 個成就 · 9 種語言',
    howTo: '方向鍵 / WASD 駕駛 · 空白鍵氮氣 · P 暫停 · M 靜音 · R 重開',
  },
  ja: {
    tagline: 'リーダーを追え——0.1秒の差が1台分の差。',
    start: 'レース開始', difficulty: '難易度', rookie: 'ルーキー', pro: 'プロ', legend: 'レジェンド',
    roster: 'ライバル', achievements: '実績', best: 'ベスト',
    lap: '周', pos: '順位', gap: '差', lead: 'リード', speed: '速度', nitro: 'ニトロ',
    paused: '一時停止', resume: '再開', restart: 'リスタート', results: 'レース結果',
    raceAgain: 'もう一度', toTitle: 'タイトル', totalTime: '合計タイム', bestLap: 'ベストラップ',
    fastestLap: '最速ラップ', youWere: '1位まであと{gap}秒——もう1レース？',
    youWon: 'サンセットGP優勝！',
    tut1: '↑ / W 長押しで加速', tut2: 'コーナーは早めにブレーキ——イン側を走れ',
    tut3: 'スペースでニトロ——光るパッドで補給',
    go: 'GO!', pressEnter: 'Enterで開始', newBest: '新記録！',
    unlocked: '実績解除：{name}', finalLap: '最終ラップ', finished: 'フィニッシュ',
    draft: 'スリップストリーム！', overtake: '追い抜いた！', driftBoost: 'ドリフトブースト！', passed: '抜かれた', offTrack: 'コースアウト', contentLine: '1コース · 5台 · 3難易度 · 8実績 · 9言語',
    howTo: '矢印 / WASDで運転 · スペースでニトロ · P 一時停止 · M ミュート · R リスタート',
  },
  ko: {
    tagline: '선두를 쫓아라 — 0.1초 차이가 한 대 길이다.',
    start: '레이스 시작', difficulty: '난이도', rookie: '루키', pro: '프로', legend: '레전드',
    roster: '라이벌', achievements: '업적', best: '최고',
    lap: '랩', pos: '순위', gap: '격차', lead: '선두', speed: '속도', nitro: '니트로',
    paused: '일시정지', resume: '계속', restart: '다시 시작', results: '레이스 결과',
    raceAgain: '다시 달리기', toTitle: '타이틀', totalTime: '총 시간', bestLap: '베스트 랩',
    fastestLap: '최고 랩', youWere: '1위까지 {gap}초 — 한 번 더?',
    youWon: '선셋 GP 우승!',
    tut1: '↑ / W를 눌러 가속', tut2: '코너 전에 미리 브레이크 — 인사이드로',
    tut3: '스페이스로 니트로 — 빛나는 패드로 충전',
    go: '출발!', pressEnter: 'Enter로 시작', newBest: '신기록!',
    unlocked: '업적 달성: {name}', finalLap: '마지막 랩', finished: '완주',
    draft: '슬립스트림!', overtake: '추월!', driftBoost: '드리프트 부스트!', passed: '추월당함', offTrack: '코스 이탈', contentLine: '1개 서킷 · 5대 차량 · 3개 난이도 · 8개 업적 · 9개 언어',
    howTo: '방향키 / WASD 운전 · 스페이스 니트로 · P 일시정지 · M 음소거 · R 재시작',
  },
  es: {
    tagline: 'Persigue al líder: cada 0,1 s de ventaja es un coche.',
    start: 'EMPEZAR CARRERA', difficulty: 'DIFICULTAD', rookie: 'Novato', pro: 'Pro', legend: 'Leyenda',
    roster: 'RIVALES', achievements: 'LOGROS', best: 'MEJOR',
    lap: 'VUELTA', pos: 'POS', gap: 'DIF', lead: 'VENTAJA', speed: 'VEL', nitro: 'NITRO',
    paused: 'PAUSA', resume: 'Seguir', restart: 'Reiniciar', results: 'RESULTADOS',
    raceAgain: 'OTRA CARRERA', toTitle: 'TÍTULO', totalTime: 'TIEMPO TOTAL', bestLap: 'MEJOR VUELTA',
    fastestLap: 'VUELTA RÁPIDA', youWere: 'Te faltaron {gap} s para el 1.º — ¿una más?',
    youWon: '¡Ganaste el GP del Atardecer!',
    tut1: 'Mantén ↑ / W para acelerar', tut2: 'Frena pronto en las curvas — traza por dentro',
    tut3: 'ESPACIO para nitro — recarga en las zonas brillantes',
    go: '¡YA!', pressEnter: 'Pulsa ENTER para empezar', newBest: '¡NUEVO RÉCORD!',
    unlocked: 'Logro desbloqueado: {name}', finalLap: 'ÚLTIMA VUELTA', finished: 'META',
    draft: '¡REBUFO!', overtake: '¡Adelantamiento!', driftBoost: '¡Impulso de derrape!', passed: '¡Te pasaron!', offTrack: 'FUERA DE PISTA', contentLine: '1 circuito · 5 coches · 3 dificultades · 8 logros · 9 idiomas',
    howTo: 'Flechas / WASD para conducir · ESPACIO nitro · P pausa · M silencio · R reinicio',
  },
  fr: {
    tagline: 'Poursuis le leader : 0,1 s d’écart, c’est une voiture.',
    start: 'DÉMARRER LA COURSE', difficulty: 'DIFFICULTÉ', rookie: 'Débutant', pro: 'Pro', legend: 'Légende',
    roster: 'RIVAUX', achievements: 'SUCCÈS', best: 'RECORD',
    lap: 'TOUR', pos: 'POS', gap: 'ÉCART', lead: 'AVANCE', speed: 'VITESSE', nitro: 'NITRO',
    paused: 'PAUSE', resume: 'Reprendre', restart: 'Recommencer', results: 'RÉSULTATS',
    raceAgain: 'ENCORE UNE COURSE', toTitle: 'TITRE', totalTime: 'TEMPS TOTAL', bestLap: 'MEILLEUR TOUR',
    fastestLap: 'TOUR LE PLUS RAPIDE', youWere: 'À {gap} s de la 1re place — une de plus ?',
    youWon: 'Tu as gagné le GP du Coucher de soleil !',
    tut1: 'Maintiens ↑ / W pour accélérer', tut2: 'Freine tôt dans les virages — passe à la corde',
    tut3: 'ESPACE pour le nitro — recharge sur les zones lumineuses',
    go: 'PARTEZ !', pressEnter: 'Entrée pour commencer', newBest: 'NOUVEAU RECORD !',
    unlocked: 'Succès débloqué : {name}', finalLap: 'DERNIER TOUR', finished: 'ARRIVÉE',
    draft: 'ASPIRATION !', overtake: 'Dépassement !', driftBoost: 'Boost de drift !', passed: 'Dépassé !', offTrack: 'HORS PISTE', contentLine: '1 circuit · 5 voitures · 3 difficultés · 8 succès · 9 langues',
    howTo: 'Flèches / WASD pour conduire · ESPACE nitro · P pause · M muet · R recommencer',
  },
  de: {
    tagline: 'Jag den Führenden — 0,1 s Rückstand ist eine Wagenlänge.',
    start: 'RENNEN STARTEN', difficulty: 'SCHWIERIGKEIT', rookie: 'Anfänger', pro: 'Profi', legend: 'Legende',
    roster: 'RIVALEN', achievements: 'ERFOLGE', best: 'BESTE',
    lap: 'RUNDE', pos: 'PLATZ', gap: 'ABSTAND', lead: 'FÜHRUNG', speed: 'TEMPO', nitro: 'NITRO',
    paused: 'PAUSE', resume: 'Weiter', restart: 'Neustart', results: 'RENNERGEBNIS',
    raceAgain: 'NOCH EIN RENNEN', toTitle: 'TITEL', totalTime: 'GESAMTZEIT', bestLap: 'BESTE RUNDE',
    fastestLap: 'SCHNELLSTE RUNDE', youWere: 'Nur {gap} s hinter Platz 1 — noch eins?',
    youWon: 'Du hast den Sunset GP gewonnen!',
    tut1: '↑ / W halten zum Beschleunigen', tut2: 'Früh bremsen — innen durch die Kurve',
    tut3: 'LEERTASTE für Nitro — auf den leuchtenden Pads auftanken',
    go: 'LOS!', pressEnter: 'Enter zum Starten', newBest: 'NEUER REKORD!',
    unlocked: 'Erfolg freigeschaltet: {name}', finalLap: 'LETZTE RUNDE', finished: 'ZIEL',
    draft: 'WINDSCHATTEN!', overtake: 'Überholt!', driftBoost: 'Drift-Boost!', passed: 'Überholt worden', offTrack: 'VON DER STRECKE', contentLine: '1 Strecke · 5 Autos · 3 Stufen · 8 Erfolge · 9 Sprachen',
    howTo: 'Pfeile / WASD fahren · LEERTASTE Nitro · P Pause · M Stumm · R Neustart',
  },
  pt: {
    tagline: 'Persiga o líder — cada 0,1 s de diferença é um carro.',
    start: 'COMEÇAR CORRIDA', difficulty: 'DIFICULDADE', rookie: 'Novato', pro: 'Pro', legend: 'Lenda',
    roster: 'RIVAIS', achievements: 'CONQUISTAS', best: 'MELHOR',
    lap: 'VOLTA', pos: 'POS', gap: 'DIF', lead: 'VANTAGEM', speed: 'VEL', nitro: 'NITRO',
    paused: 'PAUSA', resume: 'Continuar', restart: 'Reiniciar', results: 'RESULTADOS',
    raceAgain: 'OUTRA CORRIDA', toTitle: 'TÍTULO', totalTime: 'TEMPO TOTAL', bestLap: 'MELHOR VOLTA',
    fastestLap: 'VOLTA MAIS RÁPIDA', youWere: 'Faltaram {gap} s para o 1.º — mais uma?',
    youWon: 'Você venceu o GP do Pôr do Sol!',
    tut1: 'Segure ↑ / W para acelerar', tut2: 'Freie cedo nas curvas — faça a tangente',
    tut3: 'ESPAÇO para nitro — recarregue nas zonas brilhantes',
    go: 'VAI!', pressEnter: 'Enter para começar', newBest: 'NOVO RECORDE!',
    unlocked: 'Conquista desbloqueada: {name}', finalLap: 'ÚLTIMA VOLTA', finished: 'CHEGADA',
    draft: 'VÁCUO!', overtake: 'Ultrapassagem!', driftBoost: 'Boost de drift!', passed: 'Ultrapassado!', offTrack: 'FORA DA PISTA', contentLine: '1 circuito · 5 carros · 3 dificuldades · 8 conquistas · 9 idiomas',
    howTo: 'Setas / WASD para dirigir · ESPAÇO nitro · P pausa · M mudo · R reinício',
  },
};

let current = 'en';
try {
  const saved = localStorage.getItem('sunsetgp.lang');
  if (saved && STRINGS[saved]) current = saved;
} catch (e) { /* storage unavailable: stay on English */ }

export function getLang() {
  return current;
}

export function setLang(code) {
  if (!STRINGS[code]) return false;
  current = code;
  try { localStorage.setItem('sunsetgp.lang', code); } catch (e) { /* ignore */ }
  return true;
}

export function cycleLang() {
  const i = LANGUAGES.indexOf(current);
  setLang(LANGUAGES[(i + 1) % LANGUAGES.length]);
  return current;
}

export function t(key, vars) {
  let s = (STRINGS[current] && STRINGS[current][key]) || STRINGS.en[key] || key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.replace(`{${k}}`, String(v));
  }
  return s;
}
