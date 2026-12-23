import { BridgeQueue } from '../lib/bridge-queue.js';
const q = new BridgeQueue({ dshHome: process.env.TEST_HOME });
const id = process.argv[2] || '0';
for (let i = 0; i < 5; i++) q.enqueue({ eventId: `e-${id}-${i}`, characterId: 'xiyue', entryId: 'android-pet', type: 'interaction.pet.tap', payload: { i } });
