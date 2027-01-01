#include "RebeccaTab.h"
#include "RunPanel.h"

#include <QApplication>
#include <QCryptographicHash>
#include <QDataStream>
#include <QDir>
#include <QEventLoop>
#include <QFile>
#include <QLineEdit>
#include <QPlainTextEdit>
#include <QPushButton>
#include <QTemporaryDir>
#include <QTimer>
#include <stdexcept>

namespace {

void require(bool ok, const QString& reason) {
    if (!ok) throw std::runtime_error(reason.toStdString());
}

void write(const QString& path, const QByteArray& data) {
    QFile f(path);
    require(QDir().mkpath(QFileInfo(path).path()) && f.open(QIODevice::WriteOnly) &&
            f.write(data) == data.size(), path);
}

QByteArray read(const QString& path) {
    QFile f(path);
    require(f.open(QIODevice::ReadOnly), path);
    return f.readAll();
}

void entry(QDataStream& stream, const QByteArray& path, const QByteArray& data) {
    stream << quint16(path.size());
    stream.writeRawData(path.constData(), path.size());
    stream << quint64(data.size());
    stream.writeRawData(QCryptographicHash::hash(data, QCryptographicHash::Sha256).constData(), 32);
}

QByteArray patch(const QByteArray& extra) {
    QByteArray bytes;
    QDataStream out(&bytes, QIODevice::WriteOnly);
    out.setByteOrder(QDataStream::LittleEndian);
    out.writeRawData("RBP1", 4);
    out << quint32(1) << quint32(1);
    entry(out, "data/select_b.tim", "base");
    entry(out, "DATA/Select_b.tim", "base" + extra);
    out << quint32(2) << quint8(0) << quint32(0) << quint64(0) << quint32(4);
    out << quint8(1) << quint32(extra.size());
    out.writeRawData(extra.constData(), extra.size());
    return bytes;
}

void installThroughTab(const RebeccaInstall& options) {
    QLineEdit target;
    RebeccaTab tab(&target);
    tab.show();
    target.setText(options.target);
    auto fields = tab.findChildren<QLineEdit*>();
    require(fields.size() == 2, "expected just a patch and a source folder");
    for (auto* field : fields) {
        require(field->isVisible(), "new install needs both fields");
        field->setText(field->placeholderText().contains("reb.rbp") ? options.patch : options.source);
    }
    auto* panel = tab.findChild<RunPanel*>();
    QEventLoop loop;
    QObject::connect(panel, &RunPanel::stopped, &loop, &QEventLoop::quit);
    QTimer::singleShot(180000, &loop, &QEventLoop::quit);
    for (auto* button : panel->findChildren<QPushButton*>())
        if (button->text() == "Install campaign") button->click();
    require(panel->isRunning(), "install button did not start setup");
    loop.exec();
    require(!panel->isRunning(), "install timed out");
    require(options.installed(), panel->findChild<QPlainTextEdit*>()->toPlainText());
    for (auto* field : fields)
        if (field->text() == options.source) require(!field->isVisible(), "update asks for GOG again");
}

void exercise(const QString& dir) {
    RebeccaInstall setup{dir + "/My port", dir + "/reb.rbp", dir + "/GOG Games/RE1"};
    const auto original = setup.source + "/DATA/SELECT_B.TIM";
    const auto result = setup.target + "/REB/DATA/Select_b.tim";
    write(setup.patch, patch("-new"));
    write(setup.target + "/SAVE/savedat.dat", "keep");
    write(original, "wrong release");
    QString error;
    require(!setup.run({}, error) && error.contains("USA PC release"), "wrong release accepted");
    require(setup.needsImport() && !QFileInfo::exists(setup.reb()), "bad install left partial data");
    write(original, "base");
    installThroughTab(setup);
    require(read(result) == "base-new" && read(original) == "base", "unexpected install result");
    require(read(setup.usa() + "/Data/TITLEFNT.BIN").startsWith("TFNT"), "missing port font");
    setup.source.clear();
    write(setup.patch, patch("-next").chopped(1));
    require(!setup.run({}, error) && read(result) == "base-new", "corrupt update replaced campaign");
    write(setup.patch, patch("-next"));
    re1::Progress cancel;
    cancel.cancelled = [] { return true; };
    require(!setup.run(cancel, error) && read(result) == "base-new", "cancelled update replaced campaign");
    require(setup.run({}, error), error);
    require(read(result) == "base-next", "update did not use imported data");
    require(read(setup.target + "/SAVE/savedat.dat") == "keep", "lost save");
    require(read(setup.usa() + "/Data/SELECT_B.TIM") == "base", "modified USA");
}

}

int main(int argc, char** argv) {
    QApplication app(argc, argv);
    QTemporaryDir dir;
    try {
        require(dir.isValid(), "no temporary folder");
        if (app.arguments().size() == 3) {
            installThroughTab({dir.path(), app.arguments().at(2), app.arguments().at(1)});
        } else {
            exercise(dir.path());
        }
    } catch (const std::exception& e) {
        qCritical("%s", e.what());
        return 1;
    }
    return 0;
}
