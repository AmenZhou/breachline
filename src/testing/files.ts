// File scanning for the architecture, content and scope tests.
import fs from 'node:fs'
import path from 'node:path'

export const root = path.resolve(import.meta.dirname, '../..')

/** All files under a folder of the repo (recursive), as absolute paths; empty if the folder does not exist. */
export function filesUnder(rel: string, ext: RegExp = /\.(ts|json|html)$/): string[] {
  const dir = path.join(root, rel)
  if (!fs.existsSync(dir)) return []
  return (fs.readdirSync(dir, { recursive: true }) as string[]).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile() && ext.test(f))
}

export const isTest = (f: string): boolean => /\.test\.ts$/.test(f)

export const read = (f: string): string => fs.readFileSync(f, 'utf8')

/** Source text with // and block comments removed, so rules are checked against code only. */
export const stripComments = (src: string): string => src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1')

export const rel = (f: string): string => path.relative(root, f)
