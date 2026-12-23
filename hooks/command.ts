export type Request =
  | { kind: 'band'; isOn: boolean }
  | { kind: 'status' }
  | { kind: 'auto'; isOn: boolean }
  | { kind: 'threshold'; percent: number }
  | { kind: 'usage' }

/** Reads the arguments of `/usage-meter` into one request (M1-M4). */
export function parseRequest(args: string): Request {
  throw new Error('not implemented')
}
