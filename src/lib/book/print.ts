/** Print once every picture is there: browsers leave out the ones still waiting to be scrolled to. */
export async function printPage(): Promise<void> {
  const images = [...document.querySelectorAll<HTMLImageElement>('main img')];
  for (const image of images) image.loading = 'eager';
  await Promise.race([Promise.allSettled(images.map((i) => i.decode())), new Promise((done) => setTimeout(done, 15_000))]);
  window.print();
}
