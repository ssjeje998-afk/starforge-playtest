// main.js — boot: Phaser config, scene list, the shared sound engine, and
// the window.__game snapshot the playtest scripts read. Debug hooks are
// query params only (?shot=title|race|hairpin|draft|results, ?auto=1, ?ff=1);
// the game itself never touches the network.
import { TitleScene } from './scenes/title.js';
import { RaceScene } from './scenes/race.js';
import { ResultsScene } from './scenes/results.js';
import { SoundEngine } from './audio.js';

const params = new URLSearchParams(window.location.search);
const shot = params.get('shot');
const shotRace = shot === 'race' || shot === 'hairpin' || shot === 'draft' || shot === 'results';
// The shot modes open straight into the race; every scene preloads the
// assets it needs, so the first scene in the list is always self-sufficient.
const scenes = shotRace ? [RaceScene, TitleScene, ResultsScene] : [TitleScene, RaceScene, ResultsScene];

const config = {
  type: Phaser.AUTO,
  width: 1280,
  height: 720,
  backgroundColor: '#1a1030',
  parent: 'game',
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
  },
  physics: { default: 'arcade' },
  scene: scenes,
};

window.__game = { scene: 'boot', shot };
const game = new Phaser.Game(config);
game.registry.set('sound', new SoundEngine());

export { game };
