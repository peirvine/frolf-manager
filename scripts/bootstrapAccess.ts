// Fills in the site admin list, each league's member roles and members' saved names, which the database rules rely on.
// Safe to run more than once.
//
// Against the local emulators (npm run emulators running):
//   FIREBASE_DATABASE_EMULATOR_HOST=127.0.0.1:9000 GCLOUD_PROJECT=such-frolf-fb20a node scripts/bootstrapAccess.ts
// Against the real database, with credentials (gcloud auth application-default login):
//   GCLOUD_PROJECT=such-frolf-fb20a DATABASE_URL=https://such-frolf-fb20a-default-rtdb.firebaseio.com node scripts/bootstrapAccess.ts
// Or sign in as the site owner and use "Run access setup" under Site admin, then Site settings.

// What functions/bootstrap.ts exports. It's loaded by its address so it runs with the functions' own packages.
interface BootstrapModule {
  bootstrap: () => Promise<{ siteAdmins: number; leagues: number; namesCopied: number }>
}

const { bootstrap }: BootstrapModule = await import(new URL('../functions/bootstrap.ts', import.meta.url).href)

bootstrap()
  .then(result => { console.log('Done', result); process.exit(0) })
  .catch(error => { console.error(error); process.exit(1) })
