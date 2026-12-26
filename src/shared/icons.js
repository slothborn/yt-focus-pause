export function iconPaths(state) {
  const paths = {};
  for (const size of [16, 32, 48, 128]) {
    paths[size] = `icons/${state}-${size}.png`;
  }
  return paths;
}
