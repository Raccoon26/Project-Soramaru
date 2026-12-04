import 'package:flutter/foundation.dart';

const profileMembershipEnabled =
    kProfileMode && bool.fromEnvironment('DEV_MEMBERSHIP_PROFILE');

const membershipPreviewEnabled =
    (kDebugMode || profileMembershipEnabled) &&
    bool.fromEnvironment('DEV_MEMBERSHIP');
