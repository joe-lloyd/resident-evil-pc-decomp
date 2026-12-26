#pragma once

#include <QWidget>
#include "RebeccaInstall.h"

class QLineEdit;
class QLabel;
class QPushButton;
class RunPanel;

class RebeccaTab : public QWidget {
    Q_OBJECT
public:
    explicit RebeccaTab(QLineEdit* target, QWidget* parent = nullptr);

protected:
    void closeEvent(QCloseEvent* event) override;

private:
    RebeccaInstall setup() const;
    void refresh();
    void play();
    QWidget* form();

    QLineEdit* m_target;
    QLineEdit* m_patch;
    QLineEdit* m_source;
    QLabel* m_note;
    QPushButton* m_play = nullptr;
    RunPanel* m_run;
};
