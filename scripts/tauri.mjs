import { existsSync, mkdirSync } from 'node:fs'
import { dirname, delimiter, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawn, spawnSync } from 'node:child_process'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const toolchainBin = process.env.GW_MINGW_BIN || 'C:\\msys64\\ucrt64\\bin'
const cargoBin = join(process.env.USERPROFILE || '', '.cargo', 'bin')
const tauriCli = join(root, 'node_modules', '@tauri-apps', 'cli', 'tauri.js')
const useGnuToolchain = existsSync(join(toolchainBin, 'gcc.exe'))
const target = useGnuToolchain ? 'x86_64-pc-windows-gnu' : undefined

const args = process.argv.slice(2)
if (target && (args[0] === 'dev' || args[0] === 'build') && !args.includes('--target')) {
  args.push('--target', target)
}

const env = {
  ...process.env,
  PATH: [useGnuToolchain ? toolchainBin : '', cargoBin, process.env.PATH || ''].filter(Boolean).join(delimiter),
}

if (useGnuToolchain) {
  Object.assign(env, {
    RUSTUP_TOOLCHAIN: 'stable-x86_64-pc-windows-gnu',
    CARGO_TARGET_X86_64_PC_WINDOWS_GNU_LINKER: join(toolchainBin, 'gcc.exe'),
    CC_x86_64_pc_windows_gnu: join(toolchainBin, 'gcc.exe'),
    CXX_x86_64_pc_windows_gnu: join(toolchainBin, 'g++.exe'),
    AR_x86_64_pc_windows_gnu: join(toolchainBin, 'ar.exe'),
  })
}

if (args[0] === 'build') {
  if (!useGnuToolchain) {
    throw new Error(
      'The Windows installer folder picker requires the configured MinGW toolchain.',
    )
  }

  const folderPickerSource = join(root, 'src-tauri', 'installer', 'folder-picker.cpp')
  const targetTriple = target || 'x86_64-pc-windows-gnu'
  const configuredTargetRoot = process.env.CARGO_TARGET_DIR
    ? isAbsolute(process.env.CARGO_TARGET_DIR)
      ? process.env.CARGO_TARGET_DIR
      : resolve(root, process.env.CARGO_TARGET_DIR)
    : join(root, 'src-tauri', 'target')
  const folderPickerOutput = join(
    configuredTargetRoot,
    targetTriple,
    'release',
    'rino-folder-picker.exe',
  )
  mkdirSync(dirname(folderPickerOutput), { recursive: true })

  const compiler = join(toolchainBin, 'g++.exe')
  const compiled = spawnSync(
    compiler,
    [
      '-std=c++17',
      '-Os',
      '-s',
      '-municode',
      '-mwindows',
      folderPickerSource,
      '-o',
      folderPickerOutput,
      '-lole32',
      '-lshell32',
      '-luuid',
      '-ladvapi32',
    ],
    {
      cwd: root,
      env,
      encoding: 'utf8',
      windowsHide: true,
    },
  )

  if (compiled.status !== 0) {
    throw new Error(
      `Failed to build the modern installer folder picker.\n${compiled.stderr || compiled.stdout}`,
    )
  }
}

if (!existsSync(tauriCli)) {
  throw new Error('Tauri CLI is not installed. Run npm install first.')
}
const child = spawn(process.execPath, [tauriCli, ...args], {
  cwd: root,
  env,
  stdio: 'inherit',
  windowsHide: true,
})

child.on('exit', code => process.exit(code ?? 1))
