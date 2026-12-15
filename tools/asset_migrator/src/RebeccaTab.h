#pragma once
// "Rebecca's Day" tab: build the REB overlay from her patch and the game's
// USA tree (core/RebPatch.h).

#include <QWidget>

class QLineEdit;
class RunPanel;

class RebeccaTab : public QWidget {
    Q_OBJECT
public:
    explicit RebeccaTab(QWidget* parent = nullptr);

private slots:
    void onBrowsePatch();
    void onBrowseTarget();

private:
    QLineEdit* m_patch = nullptr;
    QLineEdit* m_target = nullptr;
    RunPanel* m_run = nullptr;
};
