#include "RebeccaInstall.h"

#include "core/Migrate.h"
#include "core/RebPatch.h"

#include <QDir>
#include <QFileInfo>
#include <QLockFile>
#include <QTemporaryDir>

namespace {

QString child(const QString& root, const QString& name) {
    const QDir dir(root);
    for (const auto& entry : dir.entryList(QDir::AllEntries | QDir::NoDotAndDotDot))
        if (entry.compare(name, Qt::CaseInsensitive) == 0) return dir.filePath(entry);
    return dir.filePath(name);
}

bool hasCard(const QString& root) {
    return QFileInfo(child(child(root, "Data"), "Select_b.tim")).isFile();
}

bool fail(QString& error, const QString& message) {
    error = message;
    return false;
}

bool importGame(const RebeccaInstall& setup, const QString& stage,
                const re1::Progress& progress, QString& error) {
    const QString source = QFileInfo(setup.source).canonicalFilePath();
    if (setup.source.isEmpty() || !QFileInfo(source).isDir())
        return fail(error, "Choose the folder where GOG installed Resident Evil (USA).");
    const auto relative = QDir(source).relativeFilePath(QDir(setup.target).canonicalPath());
    if (!QDir::isAbsolutePath(relative) && relative != ".." && !relative.startsWith("../"))
        return fail(error, "Choose a port folder outside the original game folder.");
    re1::PcMigrationOptions pc;
    pc.sourcePath = source.toLocal8Bit().toStdString();
    pc.targetRoot = stage.toLocal8Bit().toStdString();
    std::string err;
    if (!re1::migratePcAssets(pc, progress, &err)) return fail(error, QString::fromLocal8Bit(err.data()));
    if (!hasCard(stage + "/USA"))
        return fail(error, "Missing Data/Select_b.tim. Select the original USA PC game folder.");
    return true;
}

bool replaceOverlay(const QString& target, QTemporaryDir& stage, QString& error) {
    QDir dir;
    const auto backup = stage.filePath("previous");
    const bool replacing = QFileInfo::exists(target);
    if (replacing && !dir.rename(target, backup))
        return fail(error, "Close the game and check write access to " + target);
    if (dir.rename(stage.filePath("REB"), target)) return true;
    if (replacing && !dir.rename(backup, target)) {
        stage.setAutoRemove(false);
        return fail(error, "Could not restore the previous campaign. It is safe in " + backup);
    }
    return fail(error, "Could not install the campaign in " + target);
}

}

QString RebeccaInstall::usa() const { return child(target, "USA"); }
QString RebeccaInstall::reb() const { return child(target, "REB"); }
bool RebeccaInstall::needsImport() const { return !QFileInfo::exists(usa()); }
bool RebeccaInstall::installed() const { return !needsImport() && hasCard(reb()); }

bool RebeccaInstall::run(const re1::Progress& progress, QString& error) const {
    if (target.isEmpty() || !QFileInfo(target).isDir())
        return fail(error, "Choose the folder containing the PC port.");
    if (!QFileInfo(patch).isFile())
        return fail(error, "Unzip the campaign download and choose reb.rbp.");
    QLockFile lock(QDir(target).filePath(".re05.lock"));
    if (!lock.tryLock())
        return fail(error, "Setup is already running or the port folder is read-only.");
    const auto dest = reb();
    if (QFileInfo(dest).isSymLink() || (QFileInfo::exists(dest) && !hasCard(dest) &&
        (!QFileInfo(dest).isDir() || !QDir(dest).isEmpty())))
        return fail(error, "Move the existing REB folder aside before installing. It is not a recognised campaign.");

    QTemporaryDir stage(QDir(target).filePath(".re05-XXXXXX"));
    if (!stage.isValid()) return fail(error, stage.errorString());
    const bool fresh = needsImport();
    if (fresh && !importGame(*this, stage.path(), progress, error)) return false;
    const auto base = fresh ? stage.filePath("USA") : usa();
    const re1::RebPatchOptions opts{patch.toLocal8Bit().toStdString(), base.toLocal8Bit().toStdString(),
                                    stage.filePath("REB").toLocal8Bit().toStdString()};
    std::string err;
    if (!re1::applyRebPatch(opts, progress, &err)) return fail(error, QString::fromLocal8Bit(err.data()));
    if (progress.isCancelled()) return fail(error, "Cancelled.");
    if (!hasCard(stage.filePath("REB"))) return fail(error, "This patch lacks Rebecca's character card.");
    if (fresh && !QDir().rename(base, usa())) return fail(error, "Could not install the USA folder.");
    if (!replaceOverlay(dest, stage, error)) return false;
    progress.info("Installed. Choose New Game, then Rebecca.");
    return true;
}
