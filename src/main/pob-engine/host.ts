/**
 * Runs in an Electron utility process: loads Path of Building's own LuaJIT
 * (lua51.dll in PoB's folder) through koffi and runs bridge.lua in it, so
 * the app gets PoB's exact sheet numbers. A crash here (PoB's code is not
 * ours) takes down only this process; the engine starts a new one.
 *
 * Messages in: {id, op: 'start', pobDir, appDir, userDir, lib?, cpath?} once,
 * then {id, op, args}. Messages out: {id, ok, result} or {id, ok: false, error}.
 */
import koffi from 'koffi';
import { join } from 'node:path';

interface StartMessage {
  id: number;
  op: 'start';
  pobDir: string;
  appDir: string;
  userDir: string;
  /** The Lua library; PoB's lua51.dll unless the tests name a stock LuaJIT. */
  lib?: string;
  /** Extra package.cpath entries (tests: where lua-utf8 was built). */
  cpath?: string;
  /** Extra package.path entries (a PoB git checkout keeps lua/ in ../runtime). */
  luaPath?: string;
}

interface CallMessage {
  id: number;
  op: string;
  args?: unknown;
}

type Pointer = unknown;

interface Lua {
  newstate: () => Pointer;
  openlibs: (L: Pointer) => void;
  loadbuffer: (L: Pointer, buf: Buffer, size: number, name: string) => number;
  pcall: (L: Pointer, nargs: number, nresults: number, errfunc: number) => number;
  tolstring: (L: Pointer, idx: number, len: null) => string | null;
  settop: (L: Pointer, idx: number) => void;
  getfield: (L: Pointer, idx: number, key: string) => void;
  pushlstring: (L: Pointer, s: Buffer, len: number) => void;
}

/** LUA_GLOBALSINDEX in Lua 5.1 / LuaJIT. */
const GLOBALS = -10002;

let lua: Lua | undefined;
let state: Pointer;

/** A Lua long string that can hold anything the paths hold. */
function luaString(text: string): string {
  let eq = '';
  while (text.includes(`]${eq}]`)) eq += '=';
  return `[${eq}[${text}]${eq}]`;
}

function popError(api: Lua): string {
  const msg = api.tolstring(state, -1, null) ?? 'unknown Lua error';
  api.settop(state, 0);
  return msg;
}

function run(api: Lua, code: string, name: string): void {
  const buf = Buffer.from(code, 'utf8');
  if (api.loadbuffer(state, buf, buf.length, name) !== 0) throw new Error(popError(api));
  if (api.pcall(state, 0, 0, 0) !== 0) throw new Error(popError(api));
}

function start(msg: StartMessage): { started: true } {
  if (lua) throw new Error('Already started.');
  process.chdir(msg.pobDir);
  if (process.platform === 'win32') {
    // PoB's lua51.dll and its modules (lua-utf8.dll and so on) need PoB's folder on the DLL search path.
    const kernel32 = koffi.load('kernel32.dll');
    const setDllDirectory = kernel32.func('bool __stdcall SetDllDirectoryW(const char16_t *path)') as (p: string) => boolean;
    setDllDirectory(msg.pobDir);
  }
  const lib = koffi.load(msg.lib ?? join(msg.pobDir, 'lua51.dll'));
  koffi.opaque('lua_State');
  const api: Lua = {
    newstate: lib.func('lua_State *luaL_newstate()') as Lua['newstate'],
    openlibs: lib.func('void luaL_openlibs(lua_State *L)') as Lua['openlibs'],
    loadbuffer: lib.func('int luaL_loadbuffer(lua_State *L, const uint8_t *buff, size_t sz, const char *name)') as Lua['loadbuffer'],
    pcall: lib.func('int lua_pcall(lua_State *L, int nargs, int nresults, int errfunc)') as Lua['pcall'],
    tolstring: lib.func('const char *lua_tolstring(lua_State *L, int idx, size_t *len)') as Lua['tolstring'],
    settop: lib.func('void lua_settop(lua_State *L, int idx)') as Lua['settop'],
    getfield: lib.func('void lua_getfield(lua_State *L, int idx, const char *k)') as Lua['getfield'],
    pushlstring: lib.func('void lua_pushlstring(lua_State *L, const uint8_t *s, size_t len)') as Lua['pushlstring'],
  };
  state = api.newstate();
  if (!state) throw new Error("Path of Building's Lua didn't start.");
  api.openlibs(state);
  const prelude = [
    msg.cpath ? `package.cpath = ${luaString(msg.cpath)} .. ";" .. package.cpath` : '',
    msg.luaPath ? `package.path = ${luaString(msg.luaPath)} .. ";" .. package.path` : '',
    `POE2PC_DIR = ${luaString(msg.appDir)}`,
    `POE2PC_USERDIR = ${luaString(msg.userDir)}`,
    // PoB's start-up overwrites the global "arg"; nothing here needs it.
    'dofile(POE2PC_DIR .. "/bridge.lua")',
  ].join('\n');
  run(api, prelude, '=poe2pc');
  lua = api;
  return { started: true };
}

function call(op: string, args: unknown): unknown {
  const api = lua;
  if (!api) throw new Error('Path of Building is not started.');
  api.getfield(state, GLOBALS, 'POE2PC_CALL');
  const opBuf = Buffer.from(op, 'utf8');
  const argBuf = Buffer.from(args === undefined ? '' : JSON.stringify(args), 'utf8');
  api.pushlstring(state, opBuf, opBuf.length);
  api.pushlstring(state, argBuf, argBuf.length);
  if (api.pcall(state, 2, 1, 0) !== 0) throw new Error(popError(api));
  const text = api.tolstring(state, -1, null) ?? '';
  api.settop(state, 0);
  const reply = JSON.parse(text) as { ok: boolean; result?: unknown; error?: string };
  if (!reply.ok) throw new Error(reply.error ?? 'Path of Building failed.');
  return reply.result;
}

interface Port {
  on(event: 'message', listener: (e: { data: unknown }) => void): void;
  postMessage(message: unknown): void;
}

const port = (process as unknown as { parentPort?: Port }).parentPort;
if (!port) throw new Error('The Path of Building host runs only as a utility process.');

port.on('message', (e) => {
  const msg = e.data as StartMessage | CallMessage;
  try {
    const result = msg.op === 'start' ? start(msg as StartMessage) : call(msg.op, (msg as CallMessage).args);
    port.postMessage({ id: msg.id, ok: true, result });
  } catch (err) {
    port.postMessage({ id: msg.id, ok: false, error: err instanceof Error ? err.message : String(err) });
  }
});
port.postMessage({ id: 0, ok: true, result: 'ready' });
