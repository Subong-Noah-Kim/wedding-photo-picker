// 필름↔디지털 짝짓기용: 맥 내장 이미지 인식(Vision)으로 사진마다 그림 특징값을 뽑는다. 사진은 읽기만 한다.
// 사용: swiftc -O tools/filmprint.swift -o cache/filmprint && cache/filmprint <목록.txt> <출력.f32>
// 목록.txt 한 줄 = 파일 경로. 출력 = 줄 순서대로 이어 붙인 float32.
import Foundation
import Vision
import ImageIO

let paths = try String(contentsOfFile: CommandLine.arguments[1]).split(separator: "\n").map(String.init)
var out = [[Float]](repeating: [], count: paths.count)
let lock = NSLock()
DispatchQueue.concurrentPerform(iterations: paths.count) { i in
    autoreleasepool {
        guard let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: paths[i]) as CFURL, nil),
              let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) else { return }
        let r = VNGenerateImageFeaturePrintRequest()
        r.imageCropAndScaleOption = .scaleFill
        try? VNImageRequestHandler(cgImage: cg, options: [:]).perform([r])
        guard let o = r.results?.first as? VNFeaturePrintObservation, o.elementType == .float else { return }
        let v = o.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
        lock.lock(); out[i] = v; lock.unlock()
    }
}
let dim = out.map(\.count).max() ?? 0
var d = Data()
for v in out { (v.count == dim ? v : [Float](repeating: 0, count: dim)).withUnsafeBytes { d.append(contentsOf: $0) } }
try d.write(to: URL(fileURLWithPath: CommandLine.arguments[2]))
print("특징값 \(paths.count)장 × \(dim), 실패 \(out.filter { $0.count != dim }.count)장")
