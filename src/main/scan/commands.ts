import type { Commands } from './command'
import * as windows from './windows'

/** 今のOSの標準コマンド。 */
export const { ping, readArpTable, readDefaultRoutes }: Commands = windows
