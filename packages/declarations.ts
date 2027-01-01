import { copyFileSync } from 'node:fs'
import dts from 'vite-plugin-dts'

// NodeNext resolves the type of each entry point by its file extension.
export function declarations() {
  return dts({
    rollupTypes: true,
    pathsToAliases: false,
    afterBuild(files) {
      for (const path of files.keys()) {
        if (path.endsWith('.d.ts')) {
          copyFileSync(path, path.replace(/\.d\.ts$/, '.d.cts'))
        }
      }
    }
  })
}
