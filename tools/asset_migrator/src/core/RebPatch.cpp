#include "core/RebPatch.h"

#include "core/Sha256.h"
#include "core/Util.h"

#include <cstring>
#include <filesystem>
#include <vector>

namespace re1 {

namespace fs = std::filesystem;

namespace {

// The format, as tools/rebecca/patch/format.ts writes it.
struct Basis {
    std::string path;
    uint64_t size = 0;
    Sha256Digest hash{};
};

struct Op {
    bool copy = false;
    uint32_t basis = 0;
    uint64_t offset = 0;
    uint32_t length = 0;
    size_t addAt = 0;  // where an add's bytes start in the patch
};

struct Output {
    std::string path;
    uint64_t size = 0;
    Sha256Digest hash{};
    std::vector<Op> ops;
};

class Reader {
public:
    explicit Reader(const std::vector<uint8_t>& b) : buf_(b) {}
    bool ok() const { return ok_; }
    size_t at() const { return at_; }
    bool atEnd() const { return at_ == buf_.size(); }
    uint64_t le(int n) {
        if (!need(n)) return 0;
        uint64_t v = 0;
        for (int i = 0; i < n; i++) v |= (uint64_t)buf_[at_ + i] << (8 * i);
        at_ += n;
        return v;
    }
    std::string text() {
        const size_t n = (size_t)le(2);
        if (!need(n)) return {};
        std::string s(reinterpret_cast<const char*>(buf_.data() + at_), n);
        at_ += n;
        return s;
    }
    Sha256Digest digest() {
        Sha256Digest d{};
        if (need(32)) std::memcpy(d.data(), buf_.data() + at_, 32);
        at_ += ok_ ? 32 : 0;
        return d;
    }
    void skip(size_t n) {
        if (need(n)) at_ += n;
    }

private:
    bool need(size_t n) {
        if (ok_ && buf_.size() - at_ >= n) return true;
        ok_ = false;
        return false;
    }
    const std::vector<uint8_t>& buf_;
    size_t at_ = 0;
    bool ok_ = true;
};

// A path the patch may name: relative, '/' between parts, none of them empty, "." or "..",
// and no '\\' or ':'. Anything else could reach outside the folder it is joined to.
bool safePath(const std::string& p) {
    if (p.empty() || p.size() > 512 || p.find('\\') != std::string::npos || p.find(':') != std::string::npos) return false;
    size_t from = 0;
    for (;;) {
        const size_t slash = p.find('/', from);
        const std::string part = p.substr(from, slash == std::string::npos ? std::string::npos : slash - from);
        if (part.empty() || part == "." || part == "..") return false;
        if (slash == std::string::npos) return true;
        from = slash + 1;
    }
}

bool parse(const std::vector<uint8_t>& buf, std::vector<Basis>* bases, std::vector<Output>* outputs) {
    if (buf.size() < 12 || std::memcmp(buf.data(), "RBP1", 4) != 0) return false;
    Reader r(buf);
    r.skip(4);
    const uint32_t nb = (uint32_t)r.le(4);
    const uint32_t no = (uint32_t)r.le(4);
    for (uint32_t i = 0; i < nb && r.ok(); i++) {
        Basis b;
        b.path = r.text();
        b.size = r.le(8);
        b.hash = r.digest();
        if (!safePath(b.path)) return false;
        bases->push_back(b);
    }
    for (uint32_t i = 0; i < no && r.ok(); i++) {
        Output o;
        o.path = r.text();
        o.size = r.le(8);
        o.hash = r.digest();
        if (!safePath(o.path)) return false;
        const uint32_t n = (uint32_t)r.le(4);
        uint64_t total = 0;
        for (uint32_t k = 0; k < n && r.ok(); k++) {
            Op op;
            const uint64_t kind = r.le(1);
            if (kind == 0) {
                op.copy = true;
                op.basis = (uint32_t)r.le(4);
                op.offset = r.le(8);
                op.length = (uint32_t)r.le(4);
                if (op.basis >= nb) return false;
            } else if (kind == 1) {
                op.length = (uint32_t)r.le(4);
                op.addAt = r.at();
                r.skip(op.length);
            } else {
                return false;
            }
            total += op.length;
            o.ops.push_back(op);
        }
        // Its ops must make exactly its size, before anything is allocated for it.
        if (total != o.size) return false;
        outputs->push_back(std::move(o));
    }
    return r.ok() && r.atEnd();
}

// The real path under `root` of a '/'-joined path, each part matched without regard to case.
std::string findInsensitive(const std::string& root, const std::string& rel) {
    std::string at = root;
    size_t from = 0;
    while (from <= rel.size()) {
        const size_t slash = rel.find('/', from);
        const std::string part = rel.substr(from, slash == std::string::npos ? std::string::npos : slash - from);
        std::string hit;
        for (const std::string& name : listDirectory(at)) {
            if (toLower(name) == toLower(part)) {
                hit = name;
                break;
            }
        }
        if (hit.empty()) return {};
        at = joinPath(at, hit);
        if (slash == std::string::npos) break;
        from = slash + 1;
    }
    return at;
}

bool fail(std::string* error, const std::string& what) {
    if (error) *error = what;
    return false;
}

}  // namespace

bool applyRebPatch(const RebPatchOptions& opts, const Progress& progress, std::string* error) {
    std::vector<uint8_t> patch;
    if (!readFile(opts.patchFile, &patch)) return fail(error, "Cannot read the patch: " + opts.patchFile);
    std::vector<Basis> bases;
    std::vector<Output> outputs;
    if (!parse(patch, &bases, &outputs)) return fail(error, "Not a Rebecca's day patch, or a damaged one: " + opts.patchFile);

    // Every game file it copies from, read once and checked.
    std::vector<std::vector<uint8_t>> files(bases.size());
    for (size_t i = 0; i < bases.size(); i++) {
        if (progress.isCancelled()) return fail(error, "Cancelled.");
        progress.phase((int)i, (int)bases.size(), "Checking the game files");
        const std::string path = findInsensitive(opts.usaDir, bases[i].path);
        if (path.empty()) return fail(error, bases[i].path + " is missing from " + opts.usaDir);
        if (!readFile(path, &files[i])) return fail(error, "Cannot read " + path);
        if (files[i].size() != bases[i].size || sha256(files[i].data(), files[i].size()) != bases[i].hash) {
            return fail(error, bases[i].path + " is not the file the patch was made from. "
                               "It needs the USA PC release (GOG).");
        }
    }

    // Built into REB.new beside it, and swapped in only once every file checks out.
    const std::string staging = opts.rebDir + ".new";
    std::error_code ec;
    fs::remove_all(staging, ec);
    for (size_t i = 0; i < outputs.size(); i++) {
        if (progress.isCancelled()) {
            fs::remove_all(staging, ec);
            return fail(error, "Cancelled.");
        }
        const Output& o = outputs[i];
        progress.phase((int)i, (int)outputs.size(), "Building REB");
        std::vector<uint8_t> out;
        out.reserve((size_t)o.size);
        for (const Op& op : o.ops) {
            if (op.copy) {
                const std::vector<uint8_t>& f = files[op.basis];
                if (op.offset > f.size() || f.size() - op.offset < op.length) return fail(error, o.path + ": a copy runs past its file's end");
                out.insert(out.end(), f.begin() + (ptrdiff_t)op.offset, f.begin() + (ptrdiff_t)(op.offset + op.length));
            } else {
                out.insert(out.end(), patch.begin() + (ptrdiff_t)op.addAt, patch.begin() + (ptrdiff_t)(op.addAt + op.length));
            }
        }
        if (out.size() != o.size || sha256(out.data(), out.size()) != o.hash) {
            fs::remove_all(staging, ec);
            return fail(error, o.path + " did not come out as it should. The patch may be damaged.");
        }
        if (!writeFile(joinPath(staging, o.path), out)) {
            fs::remove_all(staging, ec);
            return fail(error, "Cannot write " + joinPath(staging, o.path));
        }
    }
    fs::remove_all(opts.rebDir, ec);
    if (ec) return fail(error, "Cannot replace " + opts.rebDir + " (is the game running?): " + ec.message() +
                                   ". The new files are in " + staging + "; run this again once it is closed.");
    fs::rename(staging, opts.rebDir, ec);
    if (ec) return fail(error, "Cannot move " + staging + " to " + opts.rebDir + ": " + ec.message());
    progress.info("Rebecca's day: " + std::to_string(outputs.size()) + " files written to " + opts.rebDir);
    return true;
}

}  // namespace re1
