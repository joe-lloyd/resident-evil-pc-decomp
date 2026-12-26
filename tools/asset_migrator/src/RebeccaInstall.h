#pragma once

#include "core/Types.h"
#include <QString>

struct RebeccaInstall {
    QString target;
    QString patch;
    QString source;

    QString usa() const;
    QString reb() const;
    bool needsImport() const;
    bool installed() const;
    bool run(const re1::Progress& progress, QString& error) const;
};
