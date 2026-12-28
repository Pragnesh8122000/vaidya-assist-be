const router = require('express').Router();
const { auth, checkPermission } = require('../middleware/auth');
const { getUsers, createUser, updateUser, deleteUser, getRoles, getPermissions } = require('../controllers/userController');

router.use(auth);

// Roles are shared by every clinic, and any public sign-up gets a doctor
// account, so no account may change them through the API.
const rolesAreReadOnly = (req, res) => res.status(403).json({
  success: false,
  message: 'Roles are shared by all clinics and cannot be changed.',
});

router.get('/', checkPermission('manage_assistants'), getUsers);
router.post('/', checkPermission('manage_assistants'), createUser);
router.put('/:id', checkPermission('manage_assistants'), updateUser);
router.delete('/:id', checkPermission('manage_assistants'), deleteUser);

router.get('/roles', checkPermission('manage_roles'), getRoles);
router.post('/roles', rolesAreReadOnly);
router.put('/roles/:id', rolesAreReadOnly);
router.delete('/roles/:id', rolesAreReadOnly);

router.get('/permissions', checkPermission('manage_roles'), getPermissions);

module.exports = router;
