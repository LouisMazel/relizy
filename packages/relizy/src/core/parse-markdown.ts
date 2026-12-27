import type { Root } from 'mdast'
import { fromMarkdown } from 'mdast-util-from-markdown'
import { gfmFromMarkdown } from 'mdast-util-gfm'
import { gfm } from 'micromark-extension-gfm'

/**
 * A markdown as the forges read it (GFM). Not exported by `core/index.ts`: its
 * types would be bundled in the ones of the package.
 */
export function parseMarkdown(markdown: string): Root {
  return fromMarkdown(markdown, {
    extensions: [
      gfm(),
    ],
    mdastExtensions: [
      gfmFromMarkdown(),
    ],
  })
}
