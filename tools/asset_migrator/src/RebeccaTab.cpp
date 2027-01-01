#include "RebeccaTab.h"

#include "RunPanel.h"
#include "Worker.h"

#include <QCloseEvent>
#include <QCoreApplication>
#include <QDir>
#include <QFileDialog>
#include <QFileInfo>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QLineEdit>
#include <QMessageBox>
#include <QProcess>
#include <QPushButton>
#include <QSettings>
#include <QVBoxLayout>

namespace {

QString gogFolder() {
#ifdef Q_OS_WIN
    QSettings games("HKEY_LOCAL_MACHINE\\SOFTWARE\\GOG.com\\Games", QSettings::Registry32Format);
    for (const auto& id : games.childGroups()) {
        const auto path = games.value(id + "/path").toString();
        if (QFileInfo(path + "/Data/Select_b.tim").isFile() &&
            QFileInfo(path + "/ResidentEvil.exe").isFile()) return path;
    }
#endif
    return {};
}

QHBoxLayout* pathRow(QLineEdit* edit, QPushButton* browse) {
    auto* layout = new QHBoxLayout;
    layout->addWidget(edit, 1);
    layout->addWidget(browse);
    return layout;
}

}

RebeccaTab::RebeccaTab(QLineEdit* target, QWidget* parent)
    : QWidget(parent), m_target(target), m_patch(new QLineEdit(this)),
      m_source(new QLineEdit(this)), m_note(new QLabel(this)), m_run(new RunPanel(this)) {
    auto* layout = new QVBoxLayout(this);
    if (!target) {
        setWindowTitle(tr("Resident Evil 0.5"));
        auto* title = new QLabel(tr("Resident Evil 0.5 — Rebecca’s Day"), this);
        title->setObjectName("campaign");
        layout->addWidget(title);
        layout->addWidget(new QLabel(tr("Billy is gone."), this));
        m_play = new QPushButton(tr("Play"), this);
        layout->addWidget(m_play);
        connect(m_play, &QPushButton::clicked, this, &RebeccaTab::play);
    } else {
        connect(target, &QLineEdit::textChanged, this, &RebeccaTab::refresh);
    }
    m_note->setWordWrap(true);
    layout->addWidget(m_note);
    auto* paths = form();
    layout->addWidget(paths);
    layout->addWidget(m_run, 1);
    connect(m_run, &RunPanel::started, this, [this, paths] {
        paths->setEnabled(false);
        if (m_play) m_play->setEnabled(false);
    });
    connect(m_run, &RunPanel::stopped, this, [this, paths] {
        paths->setEnabled(true);
        refresh();
    });
    m_run->setTaskFactory([this] {
        return new Worker([options = setup()](const re1::Progress& progress, QString& error) {
            return options.run(progress, error);
        });
    });
    refresh();
}

QWidget* RebeccaTab::form() {
    auto* paths = new QWidget(this);
    auto* rows = new QFormLayout(paths);
    rows->setContentsMargins(0, 0, 0, 0);
    const auto patch = QCoreApplication::applicationDirPath() + "/reb.rbp";
    if (QFileInfo(patch).isFile()) m_patch->setText(patch);
    m_patch->setPlaceholderText(tr("Choose reb.rbp from the unzipped campaign"));
    auto* browsePatch = new QPushButton(tr("Browse…"), paths);
    rows->addRow(tr("Campaign patch"), pathRow(m_patch, browsePatch));
    connect(browsePatch, &QPushButton::clicked, this, [this] {
        const auto file = QFileDialog::getOpenFileName(this, tr("Choose the campaign patch"),
                                                       m_patch->text(), tr("Rebecca’s Day (*.rbp)"));
        if (!file.isEmpty()) m_patch->setText(file);
    });
    m_source->setText(gogFolder());
    m_source->setPlaceholderText(tr("Folder containing the original ResidentEvil.exe"));
    auto* browseSource = new QPushButton(tr("Browse…"), paths);
    rows->addRow(tr("GOG game folder"), pathRow(m_source, browseSource));
    connect(browseSource, &QPushButton::clicked, this, [this] {
        const auto dir = QFileDialog::getExistingDirectory(this, tr("Select Resident Evil (USA)"),
                                                           m_source->text());
        if (!dir.isEmpty()) m_source->setText(dir);
    });
    return paths;
}

RebeccaInstall RebeccaTab::setup() const {
    const auto root = m_target ? m_target->text() : QCoreApplication::applicationDirPath() + "/Game";
    return {root, m_patch->text(), m_source->text()};
}

void RebeccaTab::refresh() {
    const auto options = setup();
    const bool ready = options.installed();
    if (m_play) {
        m_play->setVisible(ready);
        m_play->setEnabled(!m_run->isRunning());
    }
    auto* rows = qobject_cast<QFormLayout*>(m_source->parentWidget()->layout());
    rows->setRowVisible(1, options.needsImport());
    m_run->setActionText(ready ? tr("Update campaign") : tr("Install campaign"));
    if (ready)
        m_note->setText(tr("Choose New Game → Rebecca in the USA, Original game. Updating replaces REB and keeps your saves."));
    else if (options.needsImport())
        m_note->setText(tr("Choose your USA copy of Resident Evil. Setup copies the game data and installs the campaign. Your original stays untouched."));
    else
        m_note->setText(tr("Setup will use the USA files already in your port folder."));
}

void RebeccaTab::play() {
    const auto folder = setup().target;
    if (!QProcess::startDetached(folder + "/residentevil.exe", {}, folder))
        QMessageBox::warning(this, windowTitle(), tr("Could not start Game/residentevil.exe. Extract the full Windows kit and try again."));
}

void RebeccaTab::closeEvent(QCloseEvent* event) {
    if (m_run->isRunning()) {
        event->ignore();
        m_run->appendLog(tr("Cancel or finish the installation before closing."));
    } else {
        QWidget::closeEvent(event);
    }
}
