/** 動かすOS。 */
export type Platform = 'windows' | 'mac'

export const platformOf = (name: string): Platform => (name === 'darwin' ? 'mac' : 'windows')
