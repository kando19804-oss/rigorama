/** アプリの名前。変えるときは、補助プログラムのAssemblyTitle(許可画面に出る名前)も直す。 */
export const APP_NAME = 'Rigorama'

/** 作った人。 */
export const MAKER = '結進舎'

/** 画面と、保存した画像や動画の隅に、アプリの名前と並べて出す。年は、最初に公開した年。 */
export const COPYRIGHT = `© 2026 ${MAKER} — YUISHIN IT Systems & Development`

/**
 * 実行ファイルの名前。公開した後は、アプリの名前を変えても変えない。
 * 変えると「Windowsと一緒に始める」の登録が、なくなったファイルを指す。
 * 設定の保存先を決めるpackage.jsonのnameも、同じ理由で変えない。
 */
export const EXE_NAME = 'Rigorama'

/** Windowsがアプリを見分けるための番号。公開した後は変えない。 */
export const APP_ID = 'jp.yuishinsha.rigorama'

/**
 * Windowsが、押された通知をアプリに届けるための番号。決めておかないと、起動のたびに新しい番号が
 * 登録されて残る。アンインストールで消すので、build/installer.nshと合わせる。
 */
export const TOAST_ID = '{738DFC32-40B1-49F9-A28C-3C9E2088122F}'
