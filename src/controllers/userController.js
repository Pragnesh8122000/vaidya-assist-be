const User = require('../models/User');
const Role = require('../models/Role');
const { buildAliasQuery } = require('../utils/resolveByIdOrCode');

// Every user query is limited to the caller's `req.clinicId`, doctors included:
// public sign-up hands out the `doctor` role, so it grants no cross-clinic
// access. It only decides who may assign the `doctor` role.
const isDoctor = (req) => !!(req.user && req.user.role && req.user.role.slug === 'doctor');

// Fail closed: a missing clinic must never turn into an unfiltered query.
const refuseWithoutClinic = (req, res) => {
  if (req.clinicId) return false;
  res.status(403).json({ success: false, message: 'No clinic associated with this account.' });
  return true;
};

// Fields a caller is allowed to set/update on a User. Anything else is
// stripped to prevent mass assignment (e.g. `clinicId`, `password` hash,
// `refreshToken`, `doctorId`). `role` is gated separately below.
const ALLOWED_UPDATE_FIELDS = ['name', 'email', 'phone', 'isActive', 'role'];

// SEC-7: explicit allow-list for Role create/update so a caller cannot slip
// in arbitrary schema fields (e.g. `_id`, `__v`, timestamps). `permissions`
// is an array of Permission ObjectIds — Mongoose will validate the ref but
// we keep it as the only structured field the caller may set.
const ALLOWED_ROLE_FIELDS = ['name', 'slug', 'description', 'permissions', 'isDefault'];

function pickAllowedRole(body) {
  const out = {};
  for (const k of ALLOWED_ROLE_FIELDS) {
    if (k in body) out[k] = body[k];
  }
  return out;
}

// 4C-1: escape regex metacharacters in raw user search input before passing
// to $regex, to prevent regex injection / DoS.
const escapeRegex = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// Resolve a role id (or slug) to its document so we can guard against
// `doctor` assignment/escalation. Returns null when not found / not sent.
const resolveRole = async (roleRef) => {
  if (!roleRef) return null;
  try {
    return await Role.findById(roleRef);
  } catch {
    return null;
  }
};

// Get all users (assistants/staff)
exports.getUsers = async (req, res, next) => {
  try {
    if (refuseWithoutClinic(req, res)) return;

    const { role, search, page = 1, limit = 10 } = req.query;
    const query = { clinicId: req.clinicId };

    if (role) query.role = role;
    if (search) {
      const term = escapeRegex(search);
      query.$or = [
        { name: { $regex: term, $options: 'i' } },
        { email: { $regex: term, $options: 'i' } }
      ];
    }

    const total = await User.countDocuments(query);
    const users = await User.find(query)
      .populate('role')
      .populate('createdBy', 'name')
      .sort('-createdAt')
      .skip((page - 1) * limit)
      .limit(parseInt(limit));

    res.json({
      success: true,
      data: users,
      pagination: { total, page: parseInt(page), pages: Math.ceil(total / limit) }
    });
  } catch (error) {
    next(error);
  }
};

// Create user (assistant/staff)
exports.createUser = async (req, res, next) => {
  try {
    if (refuseWithoutClinic(req, res)) return;

    const { name, email, password, phone, role } = req.body;

    const existing = await User.findOne({ email });
    if (existing) {
      return res.status(400).json({ success: false, message: 'Email already exists.' });
    }

    // CR-2: a non-doctor caller cannot assign the `doctor` role.
    if (role) {
      const targetRole = await resolveRole(role);
      if (targetRole && targetRole.slug === 'doctor' && !isDoctor(req)) {
        return res.status(403).json({ success: false, message: 'Cannot assign doctor role' });
      }
    }

    // The new user always joins the caller's clinic; a body `clinicId` is ignored.
    const payload = {
      name, email, password, phone,
      role,
      createdBy: req.user._id,
      clinicId: req.clinicId
    };

    const user = await User.create(payload);

    const populated = await User.findById(user._id).populate('role');
    res.status(201).json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
};

// Update user
exports.updateUser = async (req, res, next) => {
  try {
    if (refuseWithoutClinic(req, res)) return;

    // CR-2: build update strictly from an allow-list to prevent mass
    // assignment of `clinicId`, `password`, `refreshToken`, `doctorId`, etc.
    const update = {};
    for (const field of ALLOWED_UPDATE_FIELDS) {
      if (req.body[field] !== undefined) {
        update[field] = req.body[field];
      }
    }

    // CR-2: a non-doctor caller cannot escalate anyone to `doctor`.
    if (update.role) {
      const targetRole = await resolveRole(update.role);
      if (targetRole && targetRole.slug === 'doctor' && !isDoctor(req)) {
        return res.status(403).json({ success: false, message: 'Cannot escalate to doctor role' });
      }
    }

    // `clinicId` is already stripped from `update` by the allow-list, so a user
    // cannot be moved to another clinic.
    const query = buildAliasQuery(req.params.id, 'username', { clinicId: req.clinicId });
    const user = await User.findOneAndUpdate(query, update, { new: true }).populate('role');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }

    res.json({ success: true, data: user });
  } catch (error) {
    next(error);
  }
};

// Delete user
exports.deleteUser = async (req, res, next) => {
  try {
    if (refuseWithoutClinic(req, res)) return;

    const query = buildAliasQuery(req.params.id, 'username', { clinicId: req.clinicId });
    const user = await User.findOneAndDelete(query);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found.' });
    }
    res.json({ success: true, message: 'User deleted.' });
  } catch (error) {
    next(error);
  }
};

// Get all roles
exports.getRoles = async (req, res, next) => {
  try {
    const roles = await Role.find().populate('permissions');
    res.json({ success: true, data: roles });
  } catch (error) {
    next(error);
  }
};

// Create role
exports.createRole = async (req, res, next) => {
  try {
    // SEC-7: build from an allow-list to prevent mass assignment of `_id` /
    // `__v` / timestamps / any future internal field.
    const payload = pickAllowedRole(req.body);
    const role = await Role.create(payload);
    const populated = await Role.findById(role._id).populate('permissions');
    res.status(201).json({ success: true, data: populated });
  } catch (error) {
    next(error);
  }
};

// Update role
exports.updateRole = async (req, res, next) => {
  try {
    // SEC-7: allow-list the update payload.
    const update = pickAllowedRole(req.body);
    const role = await Role.findByIdAndUpdate(req.params.id, update, { new: true }).populate('permissions');
    if (!role) {
      return res.status(404).json({ success: false, message: 'Role not found.' });
    }
    res.json({ success: true, data: role });
  } catch (error) {
    next(error);
  }
};

// Delete role
exports.deleteRole = async (req, res, next) => {
  try {
    const usersWithRole = await User.countDocuments({ role: req.params.id });
    if (usersWithRole > 0) {
      return res.status(400).json({ success: false, message: 'Cannot delete role assigned to users.' });
    }
    await Role.findByIdAndDelete(req.params.id);
    res.json({ success: true, message: 'Role deleted.' });
  } catch (error) {
    next(error);
  }
};

// Get all permissions
exports.getPermissions = async (req, res, next) => {
  try {
    const Permission = require('../models/Permission');
    const permissions = await Permission.find().sort('module');
    res.json({ success: true, data: permissions });
  } catch (error) {
    next(error);
  }
};