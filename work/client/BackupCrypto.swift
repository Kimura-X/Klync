// Private helper for local_backup.py. Only the operation goes on the command line.
// stdin = 32-byte key | 24-byte authenticated header | cleartext or GCM combined box.
import Foundation
import CryptoKit

let input = FileHandle.standardInput.readDataToEndOfFile()
guard CommandLine.arguments.count == 2, input.count > 56 else { exit(2) }
let key = SymmetricKey(data: input.prefix(32))
let header = input[32..<56]
let body = input.dropFirst(56)
do {
    let output: Data
    switch CommandLine.arguments[1] {
    case "seal":
        guard let combined = try AES.GCM.seal(body, using: key, authenticating: header).combined else { exit(2) }
        output = combined
    case "open":
        let box = try AES.GCM.SealedBox(combined: body)
        output = try AES.GCM.open(box, using: key, authenticating: header)
    default:
        exit(2)
    }
    try FileHandle.standardOutput.write(contentsOf: output)
} catch {
    exit(1)
}
