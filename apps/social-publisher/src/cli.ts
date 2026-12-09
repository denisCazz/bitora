// Prova veloce di fattibilità, senza server né UI:
//   SOCIAL_SECRET='app-password' node src/cli.ts verify bluesky nome.bsky.social
//   SOCIAL_SECRET='app-password' node src/cli.ts post bluesky nome.bsky.social "Testo del post"
//   SOCIAL_SECRET='token' SOCIAL_TARGET=1234 node src/cli.ts verify facebook -
//   OPENAI_API_KEY=... node src/cli.ts generate bluesky,instagram "brief della promo"
// Il segreto passa da variabile d'ambiente per non finire nella history della shell.

import { generatePosts } from './ai.ts';
import { getProvider, type Platform } from './providers/index.ts';

const [cmd, platformArg, userArg, ...rest] = process.argv.slice(2);

function usage(): never {
  console.error('Uso: node src/cli.ts verify|post <piattaforma> <username> [testo]');
  console.error('     node src/cli.ts generate <piattaforma,...> "<brief>"');
  process.exit(2);
}

if (!cmd || !platformArg) usage();

if (cmd === 'generate') {
  const brief = [userArg, ...rest].join(' ');
  const out = await generatePosts({ brief, platforms: platformArg.split(',') as Platform[] });
  console.log(JSON.stringify(out, null, 2));
  process.exit(0);
}

const provider = getProvider(platformArg);
const creds = {
  username: userArg ?? '',
  secret: process.env.SOCIAL_SECRET ?? '',
  targetId: process.env.SOCIAL_TARGET,
  serviceUrl: process.env.SOCIAL_SERVICE,
};
if (!creds.secret) {
  console.error('Imposta SOCIAL_SECRET con password/app password/token');
  process.exit(2);
}

try {
  if (cmd === 'verify') {
    const out = await provider.verify(creds);
    console.log(`✔ Login OK su ${provider.label} come ${out.displayName}`);
  } else if (cmd === 'post') {
    const text = rest.join(' ');
    if (!text) usage();
    const out = await provider.publish(creds, { text, imageUrl: process.env.SOCIAL_IMAGE });
    console.log(`✔ Pubblicato: ${out.url ?? out.id}`);
  } else {
    usage();
  }
} catch (err) {
  console.error(`✘ ${(err as Error).message}`);
  process.exit(1);
}
