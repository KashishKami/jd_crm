export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startConnectSales } = await import('./service/connectSales.service');
    startConnectSales();
  }
}
