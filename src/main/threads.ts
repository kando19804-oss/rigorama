/**
 * 裏で同時に待てる数。Nodeの既定は4つで、ファイルの読み書きも同じ枠を使う。返事をしないディスクが
 * あっても、ほかのディスクと保存を止めないように増やす。
 * 最初に枠を使うときに数が決まるので、index.tsでいちばん先に読み込むこと。
 */
const THREADS = 16
/** そのうち、ディスクの読み取りに使ってよい数。残りは、保存などのために空けておく。 */
export const DISK_THREADS = 12

process.env.UV_THREADPOOL_SIZE = String(THREADS)
