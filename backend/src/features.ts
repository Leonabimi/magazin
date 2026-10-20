// features.ts — switches for parts of the app that are built but not offered
// yet. Each is off unless the server's settings turn it on, and GET /health
// tells the app (src/prototype/features.ts), which then hides its screens.
//   VAN_SALES=on   van sales (van.ts, routes/van.ts): Vans and My van
export interface Features { vanSales: boolean }

export const features = (): Features => ({ vanSales: process.env.VAN_SALES === 'on' })
