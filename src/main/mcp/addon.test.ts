import { strFromU8, unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { addonManifest, buildAddon } from './addon'

const DIR = '/Users/me/Library/Application Support/CrankHog/mcp'

describe('the Claude Desktop add-on', () => {
  it("is a zip of the manifest, the script and the icon, pointed at this profile's folder", () => {
    const files = unzipSync(buildAddon({ version: '1.4.0', dir: DIR, scriptPath: null, script: new TextEncoder().encode('// add-on'), icon: new Uint8Array([137, 80, 78, 71]) }))
    expect(Object.keys(files).sort()).toEqual(['icon.png', 'manifest.json', 'server/crankhog-mcp.mjs'])
    expect(strFromU8(files['server/crankhog-mcp.mjs']!)).toBe('// add-on')
    const m = JSON.parse(strFromU8(files['manifest.json']!)) as ReturnType<typeof addonManifest>
    expect(m).toMatchObject({
      manifest_version: '0.3',
      name: 'crankhog',
      version: '1.4.0',
      icon: 'icon.png',
      server: { type: 'node', entry_point: 'server/crankhog-mcp.mjs', mcp_config: { command: 'node', args: ['${__dirname}/server/crankhog-mcp.mjs', '--dir', DIR] } },
      compatibility: { platforms: ['darwin', 'win32'] },
    })
  })

  it('leaves the icon out when there is none', () => {
    const files = unzipSync(buildAddon({ version: '1.4.0', dir: DIR, scriptPath: null, script: new Uint8Array(), icon: null }))
    expect(Object.keys(files)).not.toContain('icon.png')
    expect(JSON.parse(strFromU8(files['manifest.json']!))).not.toHaveProperty('icon')
  })

  it("on Windows, runs the copy of the script in CrankHog's own folder", () => {
    const dir = 'C:\\Users\\Me Too\\AppData\\Roaming\\CrankHog\\mcp'
    const files = unzipSync(buildAddon({ version: '1.4.0', dir, scriptPath: `${dir}\\crankhog-mcp.mjs`, script: new Uint8Array([1]), icon: null }))
    const m = JSON.parse(strFromU8(files['manifest.json']!)) as { server: { entry_point: string; mcp_config: { args: string[] } } }
    expect(m.server.mcp_config.args).toEqual([`${dir}\\crankhog-mcp.mjs`, '--dir', dir])
    // the add-on still carries the script its manifest names
    expect(Object.keys(files)).toContain(m.server.entry_point)
  })

  it('uses only keys the MCPB 0.3 schema knows (it refuses any other)', () => {
    const known = ['manifest_version', 'name', 'display_name', 'version', 'description', 'long_description', 'author', 'homepage', 'icon', 'server', 'tools_generated', 'license', 'compatibility']
    for (const k of Object.keys(addonManifest({ version: '1.0.0', dir: DIR, scriptPath: null, icon: true }))) expect(known).toContain(k)
  })
})
