// PATCH /api/profile — update display name and/or the single app/chat language setting.

import type { UpdateProfileRequest, UpdateProfileResponse } from '@/lib/contracts';
import { json, withRoute } from '@/lib/http';
import { updateProfile, updateProfileSchema } from '@/lib/services/profiles';

export const runtime = 'nodejs';

export const PATCH = withRoute(
  { auth: 'user', schema: updateProfileSchema },
  async ({ user, body }) => {
    const profile = await updateProfile(user.id, body as UpdateProfileRequest);
    return json<UpdateProfileResponse>({ profile });
  },
);
