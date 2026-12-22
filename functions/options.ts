// Settings for every function. index.ts imports this first, so it applies before any function is defined.
import { setGlobalOptions } from 'firebase-functions/v2'

setGlobalOptions({
  // A ceiling on what a flood of requests can cost
  maxInstances: 10,
  // Refuses calls that don't come from the app. Off until ENFORCE_APP_CHECK=true is set in functions/.env: turn it on
  // once the Firebase console's App Check page shows the site's requests as verified.
  enforceAppCheck: process.env.ENFORCE_APP_CHECK === 'true',
})
