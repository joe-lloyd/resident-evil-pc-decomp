// RE1 Asset Migrator - portable Qt GUI for migrating the game's assets.
//
// The tool is deliberately standalone: it is built from tools/asset_migrator and
// is not part of the game build (Game.vcxproj / the root CMakeLists.txt do not
// reference it).

#include "MainWindow.h"

#include "RebeccaTab.h"
#include <QApplication>
#include <QFileInfo>

int main(int argc, char** argv) {
    QApplication app(argc, argv);
    QApplication::setApplicationName(QStringLiteral("RE1 Asset Migrator"));
    QApplication::setOrganizationName(QStringLiteral("RE1 Decomp"));
    QApplication::setApplicationVersion(QStringLiteral("1.0.0"));

    if (QFileInfo(app.applicationFilePath()).completeBaseName() == "Resident Evil 0.5") {
        app.setStyle("Fusion");
        app.setStyleSheet(R"(
            QWidget { background: #16191a; color: #eeeae2; font-size: 14px; }
            QLabel#campaign { font-size: 22px; font-weight: bold; }
            QLineEdit, QPlainTextEdit { background: #0e1112; border: 1px solid #444949; padding: 6px; }
            QPushButton { background: #323838; padding: 7px 16px; border: 1px solid #535959; }
            QPushButton:hover { background: #47504e; }
            QPushButton:focus, QLineEdit:focus { border: 1px solid #dfb174; }
            QPushButton:disabled { color: #989c9b; background: #222626; }
            QProgressBar { text-align: center; border: 1px solid #414545; }
            QProgressBar::chunk { background: #4a694f; }
        )");
        RebeccaTab setup(nullptr);
        setup.resize(590, 445);
        setup.show();
        return app.exec();
    }

    MainWindow window;
    window.show();
    return app.exec();
}
