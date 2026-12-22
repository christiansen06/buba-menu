import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { listaPrecios } from './src/utils/listaPrecios.js'

// Versión de cada publicación. El mostrador la compara con /version.json para
// avisar cuando hay una nueva (el iPad puede tener el menú abierto días).
const VERSION = Date.now().toString(36)

const archivoVersion = () => ({
  name: 'buba-version',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: VERSION }) })
  },
})

// La lista de precios de la carta, para que BüBa Gestión compare con los costos.
const archivoPrecios = () => ({
  name: 'buba-precios',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'precios.json', source: JSON.stringify({ version: VERSION, ...listaPrecios() }) })
  },
})

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), archivoVersion(), archivoPrecios()],
  define: { __VERSION__: JSON.stringify(VERSION) },
})
