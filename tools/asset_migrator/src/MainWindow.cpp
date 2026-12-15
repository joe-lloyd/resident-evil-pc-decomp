#include "MainWindow.h"

#include "DcAssetsTab.h"
#include "PcAssetsTab.h"
#include "RebeccaTab.h"

#include <QTabWidget>

MainWindow::MainWindow(QWidget* parent) : QMainWindow(parent) {
    setWindowTitle(tr("RE1 Asset Migrator"));
    auto* tabs = new QTabWidget(this);
    tabs->addTab(new PcAssetsTab(tabs), tr("PC Assets"));
    tabs->addTab(new DcAssetsTab(tabs), tr("Director's Cut"));
    tabs->addTab(new RebeccaTab(tabs), tr("Rebecca's Day"));
    setCentralWidget(tabs);
    resize(760, 620);
}
