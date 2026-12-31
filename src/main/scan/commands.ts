import * as mac from '../mac/network'
import type { Commands } from './command'
import * as windows from './windows'

/** 今のOSの標準コマンド。 */
export const { arpConfirmTime, ping, readArpTable, readDefaultRoutes, readPortNames }: Commands = process.platform === 'darwin' ? mac : windows
