#include "RebeccaTab.h"

#include "RunPanel.h"
#include "Worker.h"
#include "core/RebPatch.h"

#include <QCoreApplication>
#include <QDir>
#include <QFileDialog>
#include <QFileInfo>
#include <QFormLayout>
#include <QHBoxLayout>
#include <QLabel>
#include <QLineEdit>
#include <QPushButton>
#include <QVBoxLayout>

namespace {

QWidget* pathRow(QLineEdit* edit, QPushButton* browse) {
    auto* w = new QWidget();
    auto* l = new QHBoxLayout(w);
    l->setContentsMargins(0, 0, 0, 0);
    l->addWidget(edit, 1);
    l->addWidget(browse);
    return w;
}

// The game folder's own spelling of a folder in it ("USA", "usa"...), or `name` when it has none.
QString childFolder(const QString& root, const QString& name) {
    for (const QString& e : QDir(root).entryList(QDir::Dirs | QDir::NoDotAndDotDot)) {
        if (e.compare(name, Qt::CaseInsensitive) == 0) return QDir(root).filePath(e);
    }
    return QDir(root).filePath(name);
}

}  // namespace

RebeccaTab::RebeccaTab(QWidget* parent) : QWidget(parent) {
    const QString appDir = QCoreApplication::applicationDirPath();

    m_patch = new QLineEdit(this);
    const QString beside = QDir(appDir).filePath(QStringLiteral("reb.rbp"));
    if (QFileInfo::exists(beside)) m_patch->setText(beside);
    auto* browsePatch = new QPushButton(tr("Browse..."), this);

    m_target = new QLineEdit(this);
    m_target->setText(appDir);
    auto* browseTarget = new QPushButton(tr("Browse..."), this);

    auto* form = new QFormLayout();
    form->addRow(tr("Patch (reb.rbp):"), pathRow(m_patch, browsePatch));
    form->addRow(tr("Game folder:"), pathRow(m_target, browseTarget));

    auto* note = new QLabel(
        tr("Needs the USA PC release (GOG) migrated into the game folder's USA tree. "
           "That tree is only read; the scenario is written to REB."),
        this);
    note->setWordWrap(true);

    m_run = new RunPanel(this);

    auto* layout = new QVBoxLayout(this);
    layout->addLayout(form);
    layout->addWidget(note);
    layout->addWidget(m_run, 1);

    connect(browsePatch, &QPushButton::clicked, this, &RebeccaTab::onBrowsePatch);
    connect(browseTarget, &QPushButton::clicked, this, &RebeccaTab::onBrowseTarget);

    m_run->setTaskFactory([this]() -> Worker* {
        const QString root = m_target->text();
        re1::RebPatchOptions opts;
        opts.patchFile = m_patch->text().toStdString();
        opts.usaDir = childFolder(root, QStringLiteral("USA")).toStdString();
        opts.rebDir = childFolder(root, QStringLiteral("REB")).toStdString();
        return new Worker([opts](const re1::Progress& p, QString& error) {
            std::string err;
            const bool ok = re1::applyRebPatch(opts, p, &err);
            if (!ok) error = QString::fromStdString(err);
            return ok;
        });
    });
}

void RebeccaTab::onBrowsePatch() {
    const QString f = QFileDialog::getOpenFileName(this, tr("Select her patch"), m_patch->text(),
                                                   tr("Rebecca's Day patch (*.rbp);;All files (*)"));
    if (!f.isEmpty()) m_patch->setText(f);
}

void RebeccaTab::onBrowseTarget() {
    const QString d = QFileDialog::getExistingDirectory(this, tr("Select the game folder"), m_target->text());
    if (!d.isEmpty()) m_target->setText(d);
}
