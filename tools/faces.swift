// ④ 맥 내장 얼굴 인식(Vision): 얼굴 위치, 얼굴 촬영 품질, 눈 뜬 정도, 고개 각도.
// 사용: swiftc -O tools/faces.swift -o cache/faces && cache/faces <목록.txt> <출력.jsonl>
// 목록.txt 한 줄 = "<id>\t<파일 경로>". 이미 출력에 있는 id는 건너뛴다(이어하기).
import Foundation
import Vision
import ImageIO

func eyeOpen(_ r: VNFaceLandmarkRegion2D?) -> Double? {
    guard let r = r, r.pointCount >= 4 else { return nil }
    let p = r.normalizedPoints
    let xs = p.map { Double($0.x) }, ys = p.map { Double($0.y) }
    let w = (xs.max()! - xs.min()!), h = (ys.max()! - ys.min()!)
    return w > 0 ? h / w : nil
}

let args = CommandLine.arguments
let lines = try String(contentsOfFile: args[1]).split(separator: "\n").map { $0.split(separator: "\t", maxSplits: 1).map(String.init) }
let outPath = args[2]
var done = Set<String>()
if let old = try? String(contentsOfFile: outPath) {
    for l in old.split(separator: "\n") {
        if let d = l.data(using: .utf8), let o = try? JSONSerialization.jsonObject(with: d) as? [String: Any], let id = o["id"] as? String { done.insert(id) }
    }
}
let todo = lines.filter { $0.count == 2 && !done.contains($0[0]) }
if !FileManager.default.fileExists(atPath: outPath) { FileManager.default.createFile(atPath: outPath, contents: nil) }
let fh = FileHandle(forWritingAtPath: outPath)!
fh.seekToEndOfFile()
let lock = NSLock()
var count = 0
print("얼굴 분석: \(todo.count)장 (이미 \(done.count)장 끝남)")

DispatchQueue.concurrentPerform(iterations: todo.count) { i in
    autoreleasepool {
        let id = todo[i][0], path = todo[i][1]
        var faces: [[String: Any]] = []
        if let src = CGImageSourceCreateWithURL(URL(fileURLWithPath: path) as CFURL, nil),
           let cg = CGImageSourceCreateImageAtIndex(src, 0, nil) {
            let lm = VNDetectFaceLandmarksRequest()
            let q = VNDetectFaceCaptureQualityRequest()
            let h = VNImageRequestHandler(cgImage: cg, options: [:])
            try? h.perform([lm])
            let found = lm.results ?? []
            q.inputFaceObservations = found
            try? h.perform([q])
            let qs = q.results ?? []
            for (k, f) in found.enumerated() {
                let b = f.boundingBox
                var d: [String: Any] = [
                    "box": [b.minX, 1 - b.maxY, b.width, b.height].map { (Double($0) * 10000).rounded() / 10000 },
                ]
                if k < qs.count, let fq = qs[k].faceCaptureQuality { d["q"] = (Double(fq) * 1000).rounded() / 1000 }
                if let le = eyeOpen(f.landmarks?.leftEye) { d["le"] = (le * 1000).rounded() / 1000 }
                if let re = eyeOpen(f.landmarks?.rightEye) { d["re"] = (re * 1000).rounded() / 1000 }
                if let y = f.yaw { d["yaw"] = (Double(truncating: y) * 100).rounded() / 100 }
                if let r = f.roll { d["roll"] = (Double(truncating: r) * 100).rounded() / 100 }
                faces.append(d)
            }
        }
        let o: [String: Any] = ["id": id, "faces": faces]
        if let data = try? JSONSerialization.data(withJSONObject: o) {
            lock.lock()
            fh.write(data); fh.write("\n".data(using: .utf8)!)
            count += 1
            if count % 500 == 0 { print("  \(count)/\(todo.count)"); fflush(stdout) }
            lock.unlock()
        }
    }
}
fh.closeFile()
print("끝: \(count)장")
