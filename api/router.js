const express = require('express')

const { importAll, getFiles, getDataByFolderIdAndFileName, getProcessedDataByFileId, updateValues, addNewRow, updateData, createFolderAndFile, getFoldersWithFiles, getUser, loginUser, signup, checkusername, forget_password,
  change_password, changeFolder, createFolder, checkLicenseValidityHandler, updateToUnits, getAllFoldersWithFiles, getFileBinsHandler, processFileHandler, saveWaveData, getWaveDataByFileId } = require('./controller')

const router = express.Router();

router.post('/import', importAll);
router.get('/get_files', getFiles);
router.get('/fetch_data_by_file/:file_id', getDataByFolderIdAndFileName);
router.post('/update_values', updateValues);
router.post('/addNewRow', addNewRow);
router.put('/updateData', updateData);
router.get('/files', getFoldersWithFiles);
router.get('/allFiles', getAllFoldersWithFiles);
router.get('/get_processed_data/:file_id', getProcessedDataByFileId);

router.post('/createFile', createFolderAndFile);
router.post('/change_folder', changeFolder);
router.post('/create_folder', createFolder);
router.post('/update_unit', updateToUnits);

router.get('/getuser', getUser);
router.post('/login', loginUser);
router.post('/signup', signup);
router.post('/check', checkusername);
router.post('/verifyUser', forget_password);
router.post('/resetPassword', change_password);
router.get('/check', checkLicenseValidityHandler);


router.get('/file_bins/:file_id', getFileBinsHandler);
router.post('/process_file', processFileHandler);
router.post('/save_wave_data', saveWaveData);
router.get('/get_wave_data/:file_id', getWaveDataByFileId);

module.exports = router;
